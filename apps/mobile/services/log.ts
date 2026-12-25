import { Platform } from "react-native";
import Constants from "expo-constants";
import { z } from "zod";
import { api, canUseCloud, native, pause, useMemory } from "./native";

type Detail = Record<string, string | number | boolean>;
type Entry = { at: string; event: string; detail: Detail };
const session = Math.random().toString(36).slice(2, 10).padEnd(8, "0");
let waiting: Entry[] = [];
let sending = false;
let known = "";
const on = () => canUseCloud && useMemory.getState().prefs.logs === "on";

/** The choices that decide what Saathi can do. Written again when one changes. */
function settings(): Detail {
  const { prefs } = useMemory.getState();
  let access = false;
  try {
    access = native.connected();
  } catch {}
  return {
    app: Constants.expoConfig?.version ?? "",
    android: Number(Platform.Version) || 0,
    ai: prefs.cloud === "on",
    voice: prefs.sarvam || "off",
    keep_listening: prefs.live === "on",
    language: prefs.language || "en-IN",
    accessibility: access,
  };
}
/**
 * Records one step for the activity log. Does nothing unless the user turned it on.
 * Callers leave out contacts, addresses, reminders, messages and screen text.
 */
export function log(event: string, detail: Detail = {}) {
  if (!on()) return;
  const at = new Date().toISOString();
  const now = settings();
  const state = JSON.stringify(now);
  if (state !== known) {
    known = state;
    waiting.push({ at, event: "settings", detail: now });
  }
  const short = Object.fromEntries(
    Object.entries(detail).map(([k, v]) => [
      k,
      typeof v === "string" ? v.slice(0, 300) : v,
    ]),
  );
  waiting.push({ at, event, detail: short });
  waiting = waiting.slice(-200);
  void send();
}
async function send() {
  if (sending) return;
  sending = true;
  try {
    // Group the steps of one command. This timer also runs over other apps.
    await pause(1500);
    while (waiting.length && on()) {
      const events = waiting.slice(0, 20);
      await api("events", z.object({ saved: z.number() }), undefined, {
        session,
        events,
      });
      waiting = waiting.filter((e) => !events.includes(e));
    }
  } catch {
    // The log must never disturb the assistant. Unsent steps go with the next one.
  } finally {
    sending = false;
  }
}
/** Best effort. The server also removes everything after seven days. */
export async function clearLog() {
  waiting = [];
  known = "";
  try {
    await api(
      "events/clear",
      z.object({ deleted: z.boolean() }),
      undefined,
      {},
    );
  } catch {}
}
