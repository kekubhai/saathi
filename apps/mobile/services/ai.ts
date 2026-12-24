import { z } from "zod";
import { api } from "./native";
import { schema, type Language, type Plan } from "./policy";

export type Exchange = { question: string; answer: string };
export type Prompt = {
  text: string;
  /** One shared screen image as base64 JPEG. Only while the user shares it. */
  frame?: string;
  task?: string;
  language: Language;
  pending: string;
  now: string;
  history: Exchange[];
};
export interface AssistantEngine {
  respond(
    prompt: Prompt,
    signal: AbortSignal,
    sentence: (text: string) => void,
  ): Promise<{ plan: Plan; mock: boolean }>;
}

// This transport receives only a transcript and a bounded conversation. Android
// capabilities, audio and credentials are deliberately absent from the prompt.
export const textEngine: AssistantEngine = {
  respond: (prompt, signal, sentence) =>
    api(
      "assistant/stream",
      z.object({ plan: schema, mock: z.boolean() }),
      signal,
      prompt,
      sentence,
    ),
};
