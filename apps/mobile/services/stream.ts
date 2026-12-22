import { unsafe } from "./policy";

// Split on newline bytes before decoding so a Hindi or Bengali character
// split across network packets is intact even on older Hermes runtimes.
export async function readReply(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  sentence: (value: string) => void,
  signal: AbortSignal,
): Promise<unknown> {
  const decoder = new TextDecoder();
  let line: number[] = [],
    total = 0,
    spoken = "";
  let result: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw Error("Cancelled");
      if (done) break;
      total += value.length;
      if (total > 16384) throw Error("Reply too long");
      for (const byte of value) {
        if (byte !== 10) {
          line.push(byte);
          continue;
        }
        if (!line.length) continue;
        const event = JSON.parse(decoder.decode(Uint8Array.from(line)));
        line = [];
        if (result || event.error) throw Error("Interrupted reply");
        if (typeof event.sentence === "string") {
          spoken += event.sentence;
          if (unsafe.test(spoken) || spoken.length > 320)
            throw Error("Invalid answer");
          sentence(event.sentence);
        } else {
          if (
            spoken &&
            (event.plan?.tool !== "answer" || event.plan?.detail !== spoken)
          )
            throw Error("Mismatched reply");
          result = event;
        }
      }
    }
    if (line.length || !result) throw Error("Missing final plan");
    return result;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

// Synthesis can lag generation. A single queue prevents a newer sentence
// from flushing the previous utterance, without blocking the network reader.
export class SentenceQueue {
  private tail = Promise.resolve();
  private failed = false;
  constructor(
    private signal: AbortSignal,
    private speak: (text: string) => Promise<void>,
    private onFailure: () => void,
  ) {}
  push(text: string) {
    this.tail = this.tail.then(async () => {
      if (this.signal.aborted || this.failed) return;
      try {
        await this.speak(text.trim());
      } catch {
        this.failed = true;
        if (!this.signal.aborted) this.onFailure();
      }
    });
  }
  drain() {
    return this.tail;
  }
}
