import { requireNativeModule } from "expo-modules-core";
import { readReply } from "./stream";
import { create } from "zustand";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";
export type Contact = { name: string; value: string };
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
    listener: (event: { action: string; text: string }) => void,
  ): { remove(): void };
  startLive(
    endpoint: string,
    token: string,
    mode: "voice" | "app" | "screen",
  ): Promise<void>;
  endLive(): Promise<void>;
  isLive(): boolean;
  liveListening(): boolean;
  liveFrame(): Promise<string | null>;
  takeTap(): boolean;
  end(): void;
  stop(): void;
  guide(code: string): void;
  canOverlay(): boolean;
  notchRunning(): boolean;
  setNotch(on: boolean, reduce: boolean): Promise<void>;
  recognize(lang: string, online: boolean): Promise<string>;
  speak(text: string, lang: string, rate: number): Promise<void>;
  local(op: string, data: string): Promise<string>;
  canReadContacts(): boolean;
  findContacts(name: string): Promise<Contact[]>;
  pick(): Promise<Contact | null>;
  geocode(q: string): Promise<Place[]>;
  launch(
    tool: string,
    target: string,
    detail: string,
    at: number,
  ): Promise<string>;
}
export const native = requireNativeModule<Bridge>("Saathi");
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
export function normalizeServer(value: string) {
  const raw = value.trim();
  if (!/^https:\/\/[^/?#@\s\\]+\/?$/i.test(raw)) return "";
  try {
    const url = new URL(raw);
    return url.hostname && url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
}
const endpoint =
  process.env.EXPO_PUBLIC_API_URL || (__DEV__ ? "http://10.0.2.2:8080" : "");
export function serverAddress(prefs: Record<string, string>) {
  if (prefs.server) return normalizeServer(prefs.server);
  return __DEV__ || endpoint.startsWith("https://") ? endpoint : "";
}
export async function api<T>(
  path: string,
  validator: z.ZodType<T>,
  signal?: AbortSignal,
  data?: unknown,
  sentence?: (value: string) => void,
) {
  const endpoint = serverAddress(useMemory.getState().prefs);
  if (!endpoint) throw Error("Configure HTTPS API");
  const token = await SecureStore.getItemAsync("token");
  const timeout = new AbortController();
  const abort = () => timeout.abort();
  signal?.throwIfAborted?.();
  if (signal?.aborted) throw Error("Cancelled");
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, 31000);
  try {
    const request = sentence
      ? (require("expo/fetch") as typeof import("expo/fetch")).fetch
      : fetch;
    const res = await request(endpoint + "/api/v1/" + path, {
      method: data ? "POST" : "GET",
      signal: timeout.signal,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": "application/json",
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!res.ok)
      throw Error(
        res.status === 401
          ? "Check access token"
          : res.status === 503
            ? "Check provider keys and models"
            : res.status === 429
              ? "Daily limit or storage unavailable"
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
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export const config = () =>
  api(
    "config",
    z.object({
      mock: z.literal(false),
      reasoning: z.string().optional(),
      vision: z.boolean().optional(),
    }),
  );
