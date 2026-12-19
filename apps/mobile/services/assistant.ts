import { PermissionsAndroid, Platform } from "react-native";
import { create } from "zustand";
import { z } from "zod";
import { toByteArray } from "base64-js";
import {
  api,
  native,
  useMemory,
  db,
  canUseCloud,
  type Contact,
  type Place,
} from "./native";
import {
  accessTools,
  apps,
  languages,
  local,
  phoneTools,
  policy,
  reminderID,
  Runs,
  schema,
  unsafe,
  type Language,
  type Plan,
} from "./policy";
type Turn = { role: string; text: string; private?: boolean };
type Pending = {
  p: Plan;
  cloud: boolean;
  contact?: Contact;
  places?: Place[];
  place?: Place;
  step:
    | "confirm"
    | "destination"
    | "contact"
    | "body"
    | "location"
    | "choice"
    | "question";
};
type State = {
  phase: string;
  spokenLanguage?: Language;
  turns: Turn[];
  pending?: Pending;
  notice?: string;
};
export const useAssistant = create<State>(() => ({ phase: "Idle", turns: [] }));
const set = useAssistant.setState;
const runs = new Runs();
const prefs = () => useMemory.getState().prefs;
const cloudEnabled = () => canUseCloud && prefs().cloud === "on";
export const preferredLanguage = () =>
  languages.find((v) => v === prefs().language) ?? "en-IN";
export const lang = () =>
  useAssistant.getState().spokenLanguage ?? preferredLanguage();
export function words(en: string, hi: string, bn: string) {
  return lang() === "bn-IN" ? bn : lang() === "hi-IN" ? hi : en;
}
const rate = () => Number(prefs().rate ?? 1);
function phase(phase: string) {
  set({ phase });
  void native.state(phase);
}
function turn(role: string, text: string, privateData = false) {
  set((s) => ({
    turns: [...s.turns.slice(-15), { role, text, private: privateData }],
  }));
  if (!privateData && prefs().history === "on" && !unsafe.test(text))
    void db("message", { id: role, value: text, language: lang() }).catch(() =>
      set({ notice: "History unavailable" }),
    );
}
export function stop(clear = false) {
  runs.cancel();
  native.stop();
  phase("Idle");
  set({
    pending: undefined,
    spokenLanguage: undefined,
    ...(clear ? { turns: [], notice: undefined } : {}),
  });
}
function check(signal: AbortSignal) {
  if (signal.aborted) throw Error("cancelled");
}
export async function playback(
  text: string,
  signal?: AbortSignal,
  privateData = true,
) {
  const s = signal ?? runs.start();
  native.stop();
  if (!privateData && prefs().voice !== "device" && cloudEnabled()) {
    try {
      const v = await api(
        "speech/synthesize",
        z.object({
          audio: z.string().optional(),
          mock: z.boolean().optional(),
        }),
        s,
        {
          text,
          language: lang(),
          speaker: prefs().voice ?? "shubh",
          pace: rate(),
        },
      );
      check(s);
      if (v.audio) {
        await native.play(v.audio);
        return;
      }
    } catch {
      if (!s.aborted)
        set({ notice: "Cloud speech unavailable · Using device voice" });
    }
  }
  if (!s.aborted) await native.speak(text, lang(), rate());
}
function reply(
  signal: AbortSignal,
  text: string,
  pending?: Pending,
  privateData = true,
  error = false,
) {
  check(signal);
  turn("assistant", text, privateData);
  set({ pending });
  phase(error ? "Error" : pending ? "Confirm" : "Completed");
  void playback(text, signal, privateData).catch(() => {
    if (!signal.aborted)
      set({ notice: "Install an offline voice in Android settings." });
  });
}
const unavailable = () =>
  words(
    "I could not verify that. Try again or use the app directly.",
    "पुष्टि नहीं हो पाई। फिर से कोशिश करें।",
    "যাচাই করা যায়নি। আবার চেষ্টা করুন।",
  );
const offline = () =>
  words(
    "Check your connection or API settings. You can type “Open settings” or “Reminders” offline.",
    "इंटरनेट या एपीआई जाँचें। आप सेटिंग्स या रिमाइंडर लिख सकते हैं।",
    "ইন্টারনেট বা এপিআই দেখুন। সেটিংস বা রিমাইন্ডার লিখতে পারেন।",
  );
export async function notifyPermission() {
  return (
    Number(Platform.Version) < 33 ||
    (await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    )) === "granted"
  );
}
export async function mic() {
  if (useAssistant.getState().phase === "Listening") {
    native.end();
    return;
  }
  const s = runs.start();
  native.stop();
  try {
    if (
      (await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      )) !== "granted"
    ) {
      reply(
        s,
        "Microphone permission denied. Type below or enable it in Permissions.",
        undefined,
        true,
        true,
      );
      return;
    }
    check(s);
    phase("Listening");
    if (!cloudEnabled()) {
      const text = await native.recognize(lang());
      check(s);
      await submit(text);
      return;
    }
    const raw = await native.record();
    check(s);
    phase("Transcribing");
    const result = await api(
      "speech/transcribe",
      z.object({
        transcript: z.string().min(1).max(500),
        mock: z.boolean(),
        language: z.string(),
      }),
      s,
      toByteArray(raw),
    );
    check(s);
    if (result.mock)
      set({
        notice: "MOCK · Fixed transcript “Open YouTube”, regardless of audio",
      });
    await submit(
      result.transcript,
      result.mock,
      undefined,
      undefined,
      result.mock ? undefined : languages.find((v) => v === result.language),
    );
  } catch {
    if (!s.aborted)
      reply(
        s,
        useAssistant.getState().phase === "Listening"
          ? cloudEnabled()
            ? "No clear speech. Tap to retry or type."
            : "No offline speech result. Check your Android language pack, use the keyboard microphone or tap a shortcut."
          : offline(),
        undefined,
        true,
        true,
      );
  }
}
function summary({ p, contact, place }: Pending) {
  const title = p.tool.replaceAll("_", " ");
  return [
    title,
    p.target,
    contact?.name,
    contact?.value,
    place?.address,
    p.detail,
    p.at ? new Date(p.at).toLocaleString() : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
export async function submit(
  input: string,
  mock = false,
  selected?: Place,
  picked?: Contact,
  detected?: Language,
) {
  const text = input.trim();
  if (!text) return;
  const previous = useAssistant.getState().pending;
  const s = runs.start();
  native.stop();
  set({
    pending: undefined,
    spokenLanguage: detected ?? (previous ? lang() : undefined),
  });
  const say = (t: string, next?: Pending, personal = true) =>
    reply(s, t, next, personal);
  phase("Thinking");
  try {
    if (unsafe.test(text)) {
      say("I cannot handle PINs, passwords, OTPs or payments.");
      return;
    }
    const matched = local(text, lang());
    if (matched?.tool === "cancel_task") {
      stop();
      return;
    }
    const yes = /^(yes|haan|हाँ|हां|হ্যাঁ|confirm)[.!।]?$/i.test(text);
    if (!selected && !picked)
      turn(
        "you",
        text,
        !!previous || (!!matched && phoneTools.includes(matched.tool)),
      );
    let pending: Pending | undefined;
    let approved = false;
    if (previous && previous.step === "confirm" && yes && !mock) {
      pending = previous;
      approved = true;
    } else if (previous && selected && previous.places?.includes(selected)) {
      pending = { ...previous, place: selected, step: "confirm" };
    } else if (previous && picked) {
      pending = { ...previous, contact: picked, step: "confirm" };
    } else if (
      previous &&
      ["destination", "body", "contact"].includes(previous.step) &&
      !matched
    ) {
      pending = {
        ...previous,
        p: {
          ...previous.p,
          ...(previous.step === "body" ? { detail: text } : { target: text }),
        },
      };
    } else if (matched) {
      pending = { p: matched, cloud: mock, step: "confirm" };
    } else {
      if (!cloudEnabled()) {
        say(
          "Try “Open YouTube”, “Open settings” or “Remind me in 5 minutes to drink water”.",
        );
        return;
      }
      const { plan, mock: demo } = await api(
        "assistant/interpret",
        z.object({ plan: schema, mock: z.boolean() }),
        s,
        {
          text,
          language: lang(),
          pending: previous?.p.tool ?? "",
          now:
            new Date().toLocaleString("sv-SE") +
            " " +
            Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      );
      check(s);
      if (demo) set({ notice: "MOCK · Limited example commands" });
      pending = { p: plan, cloud: true, step: "confirm" };
    }
    const p = pending.p;
    const decision = policy(p, pending.cloud);
    if (decision === "deny") {
      say("For safety, please do that directly.");
      return;
    }
    if (["cancel_task", "stop_assistant"].includes(p.tool)) {
      stop();
      return;
    }
    if (["ask_clarification", "request_confirmation"].includes(p.tool)) {
      say(
        words(
          "Please rephrase with the app name and action.",
          "ऐप का नाम और काम बताइए।",
          "অ্যাপের নাম আর কাজ বলুন।",
        ),
        { ...pending, step: "question" },
      );
      return;
    }
    if (p.tool === "prepare_uber_ride" && !p.target) {
      say(
        words(
          "Where would you like to go?",
          "आपको कहाँ जाना है?",
          "কোথায় যেতে চান?",
        ),
        { ...pending, step: "destination" },
      );
      return;
    }
    if (phoneTools.includes(p.tool)) {
      const found = useMemory
        .getState()
        .contacts.find((x) => x.id === p.target.toLowerCase());
      pending.contact ??= found;
      if (!pending.contact) {
        say(
          "Choose a phone number for " +
            (p.target || "this contact") +
            ". You can save the alias in Family.",
          { ...pending, step: "contact" },
        );
        return;
      }
      if (p.tool !== "open_dialer" && !p.detail) {
        say("What should the message say?", { ...pending, step: "body" });
        return;
      }
    }
    if (decision === "clarify") {
      say("Please repeat with a title, destination or future time.", {
        ...pending,
        step: "question",
      });
      return;
    }
    if (p.tool === "prepare_uber_ride" && !pending.place) {
      const query =
        useMemory.getState().places.find((x) => x.id === p.target.toLowerCase())
          ?.value ?? p.target;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const places = await Promise.race([
        native.geocode(query),
        new Promise<Place[]>((_, reject) => {
          timer = setTimeout(() => reject(Error("location")), 12000);
        }),
      ]).finally(() => clearTimeout(timer));
      check(s);
      if (!places.length) {
        say("No match. Give the destination with city.", {
          ...pending,
          step: "destination",
        });
        return;
      }
      if (places.length > 1) {
        say("Which destination?", { ...pending, places, step: "choice" });
        return;
      }
      pending.place = places[0];
    }
    if (!approved && decision === "confirm") {
      say(
        words("Please confirm", "पुष्टि करें", "নিশ্চিত করুন") +
          " · " +
          summary(pending),
        { ...pending, step: "confirm" },
      );
      return;
    }
    phase("Performing");
    check(s);
    const at = Date.parse(p.at) || 0;
    if (p.tool === "list_reminders") {
      const today = new Date().toDateString();
      const list = (await db()).reminders.filter(
        (r) =>
          r.status === "scheduled" &&
          (p.target !== "today" || new Date(r.at).toDateString() === today),
      );
      say(
        list
          .slice(0, 5)
          .map((r) => r.title + " " + new Date(r.at).toLocaleString())
          .join(". ") || "No upcoming reminders.",
      );
      return;
    }
    if (p.tool === "create_reminder") {
      if (!(await notifyPermission())) {
        say("Notifications are off. No reminder created.");
        return;
      }
      check(s);
      const id = reminderID(p.target, at);
      if (useMemory.getState().reminders.some((x) => x.id === id)) {
        say("That reminder is already on your list.");
        return;
      }
      await db("remind", {
        id,
        value: p.target,
        at,
        repeat: p.detail === "daily" ? "daily" : "once",
      });
      say(
        words(
          "Reminder saved. Delivery time is approximate.",
          "रिमाइंडर सहेजा गया। समय अनुमानित है।",
          "রিমাইন্ডার রাখা হয়েছে। সময় আনুমানিক।",
        ),
        undefined,
        false,
      );
      return;
    }
    if (p.tool === "delete_reminder") {
      const matches = useMemory
        .getState()
        .reminders.filter(
          (x) => x.title.toLowerCase() === p.target.toLowerCase(),
        );
      if (matches.length !== 1) {
        say("Choose the exact reminder in Reminders.");
        return;
      }
      await db("delete", { id: matches[0]!.id });
      say("Removed from Reminders.");
      return;
    }
    if (p.tool === "search_contacts") {
      const person = useMemory
        .getState()
        .contacts.find((x) => x.id === p.target.toLowerCase());
      say(
        person
          ? person.name + " · " + person.value
          : "Use Family to choose one phone number.",
      );
      return;
    }
    if (accessTools.includes(p.tool)) {
      if (!native.connected()) {
        say("Enable optional accessibility in Settings first.");
        return;
      }
      await native.leave();
      await new Promise((r) => setTimeout(r, 550));
      check(s);
      const outcome = await native.assist(p.tool, lang());
      if (outcome !== "Requested")
        say(
          "Unavailable on this screen. Hold the bubble and choose Read aloud on a supported screen.",
        );
      else phase("Completed");
      return;
    }
    if (p.tool === "speak_text") {
      say(p.detail);
      return;
    }
    if (["translate_selected_text", "explain_screen"].includes(p.tool)) {
      say("Screen text stays on this device. Try Read screen.");
      return;
    }
    const fallback = p.tool.replace(/^(open|search)_/, "");
    const guide =
      apps.includes(fallback) &&
      !["open_google_maps", "search_youtube"].includes(p.tool);
    const target = guide
      ? fallback
      : (pending.place?.address ?? pending.contact?.value ?? p.target);
    const status = await native.launch(
      guide ? "open_app" : p.tool,
      target,
      pending.place?.coords ?? p.detail,
      at,
    );
    check(s);
    if (status !== "dispatched") {
      say("No compatible app found. Check installation or open it manually.");
      return;
    }
    if (guide && p.target) {
      say("App requested. Search for " + p.target + " there.");
      return;
    }
    const app =
      p.tool === "open_app"
        ? target
        : (
            {
              prepare_uber_ride: "uber",
              draft_whatsapp_message: "whatsapp",
              search_youtube: "youtube",
              open_google_maps: "maps",
              search_location: "maps",
            } as Record<string, string>
          )[p.tool];
    if (app && native.connected() && native.visible) {
      await new Promise((r) => setTimeout(r, 650));
      check(s);
      const visible = await native.visible(app);
      check(s);
      if (visible) {
        say(
          words(
            "The app is open. Review the details there.",
            "ऐप खुल गया है। जानकारी जाँच लें।",
            "অ্যাপ খুলেছে। তথ্য দেখে নিন।",
          ),
          undefined,
          false,
        );
        return;
      }
    }
    say(
      words(
        "Request sent to Android. Please check the app.",
        "अनुरोध भेजा गया। ऐप में जाँच करें।",
        "অনুরোধ পাঠানো হয়েছে। অ্যাপে দেখে নিন।",
      ),
      undefined,
      false,
    );
  } catch (e) {
    if (!s.aborted)
      reply(
        s,
        e instanceof Error &&
          /^(Check provider|Check access|Daily limit)/.test(e.message)
          ? e.message
          : useAssistant.getState().phase === "Thinking"
            ? offline()
            : unavailable(),
        undefined,
        true,
        true,
      );
  }
}
