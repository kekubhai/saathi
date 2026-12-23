import { PermissionsAndroid, Platform } from "react-native";
import { quiet } from "./voice";
import { textEngine } from "./ai";
import {
  native,
  useMemory,
  db,
  canUseCloud,
  pref,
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
  unsafe,
  type Language,
} from "./policy";
import { SentenceQueue } from "./stream";
import { sarvam, synthesize, transcribe } from "./sarvam";
import {
  useAssistant,
  set,
  runs,
  resetSession,
  phase,
  displayPhase,
  type Pending,
} from "./session";
export { useAssistant } from "./session";
useAssistant.subscribe((next, prev) => {
  if (displayPhase(next) !== displayPhase(prev))
    void native.state(displayPhase(next));
});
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
function turn(
  role: string,
  text: string,
  privateData = false,
  shareable = false,
) {
  set((s) => ({
    turns: [
      ...s.turns.slice(-15),
      { role, text, private: privateData, shareable },
    ],
  }));
  if (!privateData && prefs().history === "on" && !unsafe.test(text))
    void db("message", { id: role, value: text, language: lang() }).catch(() =>
      set({ notice: "History unavailable" }),
    );
}
export function stop(clear = false) {
  resetSession(clear);
  native.stop();
  quiet();
}
function check(signal: AbortSignal) {
  if (signal.aborted) throw Error("cancelled");
}
type Clip = Promise<string | undefined> | undefined;
function clip(text: string, signal: AbortSignal): Clip {
  if (!sarvam()) return;
  return synthesize(text, lang(), rate(), signal).catch(() => {
    if (!signal.aborted)
      set({ notice: "Sarvam voice unavailable · Using phone voice" });
    return undefined;
  });
}
async function utter(text: string, signal: AbortSignal, ready?: Clip) {
  const audio = ready && (await ready);
  if (signal.aborted) return;
  if (audio)
    try {
      await native.play(audio);
      return;
    } catch {
      if (signal.aborted) return;
    }
  await native.speak(text, lang(), rate());
}
/** Only shareable text may use the Sarvam voice. Everything else stays on the phone. */
export async function playback(
  text: string,
  signal = runs.start(),
  shareable = false,
) {
  if (signal.aborted) return;
  native.stop();
  set({ speaking: true });
  try {
    await utter(text, signal, shareable ? clip(text, signal) : undefined);
  } finally {
    if (!signal.aborted) {
      set({ speaking: false });
    }
  }
}
function reply(
  signal: AbortSignal,
  text: string,
  pending?: Pending,
  privateData = true,
  error = false,
  shareable = !privateData,
) {
  check(signal);
  turn("assistant", text, privateData, shareable);
  set({ pending });
  phase(error ? "Error" : pending ? "Confirm" : "Completed");
  void playback(text, signal, shareable).catch(() => {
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
export async function allowOnline() {
  await pref("online", "on");
  await mic();
}
export async function mic() {
  if (useAssistant.getState().phase === "Listening") {
    native.end();
    return;
  }
  const s = runs.start();
  native.stop();
  set({ speaking: false, partial: "" });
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
    quiet();
    set({ offer: undefined, notice: undefined });
    phase("Listening");
    if (sarvam()) {
      const recording = await transcribe(lang(), s);
      quiet();
      phase("Thinking");
      const { text, language } = await recording.send();
      check(s);
      quiet(text);
      await submit(text, undefined, undefined, language);
      return;
    }
    // Android returns the final transcript. Partial words stay in the UI.
    const text = await native.recognize(lang(), prefs().online === "on");
    check(s);
    quiet(text);
    await submit(text);
  } catch (e) {
    if (s.aborted) return;
    const listening = useAssistant.getState().phase === "Listening";
    const code = (e as { code?: string } | null)?.code;
    quiet();
    if (listening && code === "STOPPED") {
      stop();
      return;
    }
    if (listening) {
      const offer = code === "OFFLINE" && prefs().online !== "on";
      reply(s, trouble(code), undefined, true, true, code !== "NETWORK");
      set({ offer });
      return;
    }
    const message = e instanceof Error ? e.message : "";
    reply(
      s,
      setupProblem.test(message)
        ? message
        : trouble(message === "Unclear" ? undefined : "NETWORK"),
      undefined,
      true,
      true,
    );
  }
}
const setupProblem = /^(Check provider|Check access|Daily limit)/;
function trouble(code?: string) {
  if (code === "OFFLINE")
    return words(
      "This phone has no offline speech for this language yet.",
      "इस फ़ोन में ऑफ़लाइन आवाज़ की सुविधा नहीं है।",
      "এই ফোনে অফলাইন ভয়েস নেই।",
    );
  if (code === "NETWORK")
    return words(
      "Voice needs internet right now. Check your connection.",
      "आवाज़ के लिए इंटरनेट चाहिए। कनेक्शन जाँचें।",
      "ভয়েসের জন্য ইন্টারনেট দরকার। সংযোগ দেখুন।",
    );
  if (code === "SERVICE")
    return words(
      "Speech service is off on this phone. Update or enable the Google app, then try again.",
      "फ़ोन की आवाज़ सेवा बंद है। गूगल ऐप चालू करके फिर कोशिश करें।",
      "ফোনের ভয়েস সেবা বন্ধ। গুগল অ্যাপ চালু করে আবার চেষ্টা করুন।",
    );
  return words(
    "I didn’t catch that. Tap the mic and try again.",
    "सुनाई नहीं दिया। माइक दबाकर फिर बोलिए।",
    "শুনতে পাইনি। মাইক চেপে আবার বলুন।",
  );
}
const title = (app: string) =>
  ({ whatsapp: "WhatsApp", youtube: "YouTube", maps: "Google Maps" })[app] ??
  app.charAt(0).toUpperCase() + app.slice(1);
function summary({ p, contact, place }: Pending) {
  return [
    p.tool.replaceAll("_", " "),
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
    speaking: false,
    partial: "",
    notice: undefined,
  });
  const say = (
    t: string,
    next?: Pending,
    personal = true,
    shareable = !personal,
  ) => reply(s, t, next, personal, false, shareable);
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
    const yes =
      /^(yes|yeah|yep|ok|okay|sure|haan|ha|ji|haan ji|theek hai|confirm|हाँ|हां|जी|हाँ जी|हां जी|ठीक है|হ্যাঁ|হ্যা|ঠিক আছে)( please)?[.!।]?$/i.test(
        text,
      );
    if (!selected && !picked)
      turn(
        "you",
        text,
        !!previous || (!!matched && phoneTools.includes(matched.tool)),
      );
    let pending: Pending | undefined;
    let approved = false;
    if (previous && previous.step === "confirm" && yes) {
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
      pending = { p: matched, cloud: false, step: "confirm" };
    } else {
      if (!cloudEnabled()) {
        say(
          words(
            "I can’t do that yet. Try “Open WhatsApp” or “Play old Hindi songs”.",
            "यह मैं अभी नहीं कर सकता। कहें “व्हाट्सएप खोलो”।",
            "এটা এখনও পারি না। বলুন “ইউটিউব খোলো”।",
          ),
          undefined,
          true,
          true,
        );
        return;
      }
      let spoken = "";
      const history = useAssistant.getState().context;
      // Fetch each voice clip as its sentence arrives, so they play without gaps.
      const clips: Clip[] = [];
      const queue = new SentenceQueue(
        s,
        async (sentence) => {
          set({ speaking: true });
          try {
            await utter(sentence, s, clips.shift());
          } finally {
            if (!s.aborted) set({ speaking: false });
          }
        },
        () =>
          set({
            speaking: false,
            notice: "Install an offline voice in Android settings.",
          }),
      );
      const { plan, mock: demo } = await textEngine.respond(
        {
          text,
          language: lang(),
          pending: previous?.p.tool ?? "",
          history,
          now:
            new Date().toLocaleString("sv-SE") +
            " " +
            Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        s,
        (sentence) => {
          check(s);
          spoken += sentence;
          set({ partial: spoken });
          clips.push(clip(sentence.trim(), s));
          queue.push(sentence);
        },
      );
      check(s);
      if (plan.tool === "answer" && policy(plan, true) === "allow" && !demo) {
        set({
          context: [...history, { question: text, answer: plan.detail }].slice(
            -2,
          ),
        });
        if (spoken) {
          turn("assistant", plan.detail, true, true);
          set({ partial: "", spokenLanguage: plan.language });
          phase("Completed");
          await queue.drain();
          check(s);
          set({ speaking: false });
          return;
        }
      }
      if (demo)
        set({ notice: "Demo mode · Configure a provider key on the server." });
      pending = { p: plan, cloud: true, step: "confirm" };
    }
    const p = pending.p;
    const decision = policy(p, pending.cloud);
    if (decision === "deny") {
      say("For safety, please do that directly.");
      return;
    }
    if (p.tool === "answer") {
      set({ spokenLanguage: p.language });
      say(p.detail, undefined, true, pending.cloud);
      return;
    }
    if (["cancel_task", "stop_assistant"].includes(p.tool)) {
      stop();
      return;
    }
    if (["ask_clarification", "request_confirmation"].includes(p.tool)) {
      say(
        p.detail.trim() ||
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
        true,
        true,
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
      const wanted = p.tool === "open_app" || guide ? title(target) : "";
      say(
        wanted
          ? words(
              "I couldn’t find " + wanted + " on this phone.",
              wanted + " इस फ़ोन में नहीं मिला।",
              wanted + " এই ফোনে পাইনি।",
            )
          : "No compatible app found for that.",
      );
      return;
    }
    set({ launched: true });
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
    if (app && apps.includes(app) && native.connected()) {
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
      app
        ? words(
            "Opening " + title(app) + ".",
            title(app) + " खोल रहा हूँ।",
            title(app) + " খুলছি।",
          )
        : words(
            "Opened. Please check the details there.",
            "खोल दिया है। वहाँ जानकारी जाँच लें।",
            "খুলেছি। সেখানে তথ্য দেখে নিন।",
          ),
      undefined,
      false,
    );
  } catch (e) {
    if (s.aborted) return;
    // A broken stream cannot keep speaking after the error or dispatch a tool.
    const recovery = runs.start();
    native.stop();
    set({ partial: "", speaking: false });
    reply(
      recovery,
      e instanceof Error && setupProblem.test(e.message)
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
