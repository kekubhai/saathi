import { z } from "zod";
import { api, canUseCloud, native, useMemory } from "./native";
import { languages, unsafe, type Language } from "./policy";

export const speakers = ["shubh", "ritu"] as const;

/** The chosen Sarvam voice, or undefined while the phone handles speech. Off by default. */
export const sarvam = () =>
  canUseCloud
    ? speakers.find((v) => v === useMemory.getState().prefs.sarvam)
    : undefined;

export async function transcribe(language: Language, signal: AbortSignal) {
  const audio = await native.record();
  if (signal.aborted) throw Error("cancelled");
  return {
    // Upload separately so the screen can stop showing "listening" first.
    send: async (): Promise<{ text: string; language?: Language }> => {
      const reply = await api(
        // Short Bengali phrases can be mistaken for Hindi, so name the chosen
        // language. English is the default setting, so let Sarvam detect there.
        "speech/transcribe" +
          (language === "en-IN" ? "" : "?language=" + language),
        z.object({
          transcript: z.string().min(1).max(1200),
          language: z.string(),
          mock: z.boolean(),
        }),
        signal,
        Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)),
      );
      // Demo mode returns a fixed sentence. Never act on words nobody said.
      if (reply.mock) throw Error("Check provider keys and models");
      return {
        text: reply.transcript,
        language: languages.find((v) => v === reply.language),
      };
    },
  };
}

/** Audio for one reply, or undefined when the phone's own voice should read it. */
export async function synthesize(
  text: string,
  language: Language,
  pace: number,
  signal: AbortSignal,
) {
  const speaker = sarvam();
  if (!speaker || unsafe.test(text)) return;
  const reply = await api(
    "speech/synthesize",
    z.object({ audio: z.string().optional() }),
    signal,
    { text, language, speaker, pace },
  );
  return reply.audio;
}
