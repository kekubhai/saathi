import { TextDecoder, TextEncoder } from "node:util";
import { readReply, SentenceQueue } from "../services/stream";
Object.assign(globalThis, { TextDecoder });
function reader(events: unknown[]) {
  const bytes = Array.from(
    new TextEncoder().encode(
      events.map((e) => JSON.stringify(e) + "\n").join(""),
    ),
  );
  return {
    read: async () =>
      bytes.length
        ? { done: false, value: Uint8Array.of(bytes.shift()!) }
        : { done: true },
    releaseLock: jest.fn(),
    cancel: jest.fn(async () => {}),
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
}
test("split UTF-8 replies arrive in order", async () => {
  const parts = ["नमस्ते।", " কেমন আছো?"];
  const receive = jest.fn();
  const final = { plan: { tool: "answer", detail: parts.join("") } };
  await expect(
    readReply(
      reader([...parts.map((sentence) => ({ sentence })), final]),
      receive,
      new AbortController().signal,
    ),
  ).resolves.toEqual(final);
  expect(receive.mock.calls.flat()).toEqual(parts);
});
test.each([
  [{ sentence: "OTP 1234" }],
  [{ sentence: "Hello." }, { plan: { tool: "open_app" } }],
  [{ sentence: "Hello." }, { error: "interrupted" }],
  [{ sentence: "Hello." }],
])("reject incomplete, sensitive or mixed streams", async (...events) => {
  await expect(
    readReply(reader(events), jest.fn(), new AbortController().signal),
  ).rejects.toThrow();
});
test("stop prevents playback of queued sentences", async () => {
  const ac = new AbortController();
  let done!: () => void;
  const speak = jest.fn(
    () =>
      new Promise<void>((resolve) => {
        done = resolve;
      }),
  );
  const q = new SentenceQueue(ac.signal, speak, jest.fn());
  q.push("First.");
  q.push("Second.");
  await Promise.resolve();
  expect(speak).toHaveBeenCalledTimes(1);
  ac.abort();
  done();
  await q.drain();
  expect(speak).toHaveBeenCalledTimes(1);
});
