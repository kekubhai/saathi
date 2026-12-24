import { requireNativeModule } from "expo-modules-core";
import { readReply } from "./stream";
import { create } from "zustand";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";
export type Contact = { name: string; value: string };
export type App = { id: string; name: string; icon: string };
export type Place = { address: string; coords: string };
type Memory = {
  prefs: Record<string, string>;
  contacts: (Contact & { id: string })[];
  places: { id: string; value: string }[];
  reminders: {
    id: string;
    title: string;
    status: string;
    at: number;
    repeat: string;
  }[];
  history: { role: string; text: string }[];
};
export type LiveMode = "voice" | "app" | "screen";
export type LiveEvent = {
  action: string;
  text: string;
  language: string;
  /** The words began while Saathi was talking, so they may be its own voice. */
  overlap: boolean;
};
interface Bridge {
  addListener(
    event: "command",
    listener: (event: { action: string }) => void,
  ): { remove(): void };
  addListener(
    event: "voice",
    listener: (event: { level?: number; text?: string }) => void,
  ): { remove(): void };
  addListener(
    event: "live",
    listener: (event: LiveEvent) => void,
  ): { remove(): void };
  /** Saathi must be in front, or its floating button must have just been tapped. */
  startLive(
    endpoint: string,
    token: string,
    lang: string,
    mode: LiveMode,
  ): Promise<void>;
  endLive(): Promise<void>;
  isLive(): boolean;
  liveListening(): boolean;
  /** The latest shared image, or null when nothing is shared right now. */
  liveFrame(): Promise<string | null>;
  /** Show a short fixed hint on the floating button. */
  guide(code: string): void;
  canOverlay(): boolean;
  notchRunning(): boolean;
  setNotch(on: boolean, reduce: boolean): Promise<void>;
  canReadContacts(): boolean;
  /** Matched on the phone. Never the whole contact list. */
  findContacts(name: string): Promise<Contact[]>;
  takeTap(): boolean;
  end(): void;
  stop(): void;
  connected(): boolean;
  visible(app: string): Promise<boolean>;
  state(s: string): Promise<void>;
  recognize(lang: string, online: boolean): Promise<string>;
  /** One spoken turn as base64 WAV. Only for the opt-in Sarvam service. */
  record(): Promise<string>;
  play(audio: string): Promise<void>;
  speak(text: string, lang: string, rate: number): Promise<void>;
  local(op: string, data: string): Promise<string>;
  pick(): Promise<Contact | null>;
  geocode(q: string): Promise<Place[]>;
  launch(
    tool: string,
    target: string,
    detail: string,
    at: number,
  ): Promise<string>;
  leave(): Promise<boolean>;
  /** Apps with a launcher icon. Shown on screen only, never stored or sent. */
  installed(): Promise<App[]>;
  /** Press Install in Play Store for this app, after the user agrees. Returns the name, or "". */
  install(name: string): Promise<string>;
  /** The floating button was tapped but voice cannot start there. Open Saathi and listen. */
  front(): Promise<void>;
  /** setTimeout pauses while another app is in front. This does not. */
  wait(ms: number): Promise<void>;
  assist(tool: string, lang: string): Promise<string>;
}
export const native = requireNativeModule<Bridge>("Saathi");
/** This code is newer than the installed app, which happens during development. */
export const outdated = typeof native.startLive !== "function";
// A development app built before the native timer existed can still load this code.
export const pause = (ms: number) =>
  typeof native.wait === "function"
    ? native.wait(ms)
    : new Promise<void>((resolve) => setTimeout(resolve, ms));
export const useMemory = create<Memory>(() => ({
  prefs: {},
  contacts: [],
  places: [],
  reminders: [],
  history: [],
}));
export async function db(op = "list", body: Record<string, unknown> = {}) {
  const result = JSON.parse(
    await native.local(op, JSON.stringify(body)),
  ) as Memory;
  useMemory.setState(result, true);
  return result;
}
export const pref = (id: string, value: string) => db("pref", { id, value });
// Inlined at build time. Metro caches this file, so clear its cache after a change.
export const endpoint =
  process.env.EXPO_PUBLIC_API_URL || (__DEV__ ? "http://10.0.2.2:8080" : "");
export const canUseCloud =
  !!endpoint && (__DEV__ || endpoint.startsWith("https://"));
/** Live voice uploads speech, so it always needs HTTPS. */
export const canLive =
  canUseCloud &&
  endpoint.startsWith("https://") &&
  Number(Platform.Version) >= 30;
export async function api<T>(
  path: string,
  validator: z.ZodType<T>,
  signal?: AbortSignal,
  data?: unknown,
  sentence?: (value: string) => void,
) {
  if (!canUseCloud) throw Error("Configure HTTPS API");
  const token = await SecureStore.getItemAsync("token");
  const timeout = new AbortController();
  const abort = () => timeout.abort();
  signal?.throwIfAborted?.();
  if (signal?.aborted) throw Error("Cancelled");
  signal?.addEventListener("abort", abort);
  let finished = false;
  void pause(31000).then(() => {
    if (!finished) abort();
  });
  try {
    const wav = data instanceof Uint8Array;
    const request = sentence
      ? (require("expo/fetch") as typeof import("expo/fetch")).fetch
      : fetch;
    const res = await request(endpoint + "/api/v1/" + path, {
      method: data ? "POST" : "GET",
      signal: timeout.signal,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": wav ? "audio/wav" : "application/json",
      },
      body: wav
        ? (data.buffer as ArrayBuffer)
        : data
          ? JSON.stringify(data)
          : undefined,
    });
    if (!res.ok)
      throw Error(
        res.status === 401
          ? "Check access token"
          : res.status === 503
            ? "Check provider keys and models"
            : res.status === 429
              ? "Daily limit or storage unavailable"
              : res.status === 422
                ? "Unclear"
                : "Request unavailable",
      );
    if (
      sentence &&
      res.body &&
      res.headers.get("content-type")?.includes("application/x-ndjson")
    ) {
      return validator.parse(
        await readReply(res.body.getReader(), sentence, timeout.signal),
      );
    }
    return validator.parse(await res.json());
  } finally {
    finished = true;
    signal?.removeEventListener("abort", abort);
  }
}
/** What the server supports. Older servers reject fields they do not know. */
export const server: { vision?: boolean } = {};
export const config = async () => {
  const found = await api(
    "config",
    z.object({
      mock: z.boolean(),
      reasoning: z.string().optional(),
      speech: z.boolean().optional(),
      vision: z.boolean().optional(),
    }),
  );
  server.vision = found.vision;
  return found;
};
