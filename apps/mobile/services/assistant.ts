import { AppState, Linking, PermissionsAndroid, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { quiet } from "./voice";
import { choiceIndex, contactMatches, contactPrompt } from "./contacts";
import { textEngine } from "./ai";
import { log } from "./log";
import {
  native,
  useMemory,
  db,
  canLive,
  canUseCloud,
  endpoint,
  pause,
  pref,
  server,
  type App,
  type Contact,
  type LiveEvent,
  type LiveMode,
  type Place,
} from "./native";
import {
  accessTools,
  appName,
  apps,
  languages,
  local,
  phoneTools,
  policy,
  reminderID,
  unsafe,
  type Language,
  type Plan,
  type Tool,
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
/** Another app is in front and the user spoke through the floating notch. */
const away = () => AppState.currentState === "background";
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
/** Same rule as opening by name: exact, then starts with, then contains. */
export function findApp(list: App[], spoken: string) {
  const q = key(appName(spoken));
  if (q.length < 2) return;
  const near = (test: (name: string) => boolean) =>
    list
      .filter((x) => test(key(x.name)))
      .sort((a, b) => a.name.length - b.name.length)[0];
  return (
    near((n) => n === q) ??
    (q.length > 2 ? near((n) => n.startsWith(q)) : undefined) ??
    (q.length > 3 ? near((n) => n.includes(q)) : undefined)
  );
}
export function stop(clear = false) {
  resetSession(clear);
  native.guide("");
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
  log("said", {
    text: shareable ? text : "[private]",
    ...(pending ? { waiting_for: pending.step } : {}),
    ...(error ? { error } : {}),
  });
  turn("assistant", text, privateData, shareable);
  const manual =
    pending?.step === "contact" &&
    !pending.candidates &&
    !native.canReadContacts();
  if (pending) native.guide(manual ? "permission" : pending.step);
  else if (error) native.guide("error");
  set({ pending });
  phase(error ? "Error" : pending ? "Confirm" : "Completed");
  // Without contact access, the number is chosen on Saathi's own screen.
  if (away() && manual) open();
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
/** Bring Saathi in front of another app. */
const open = () => void native.launch("front", "", "", 0).catch(() => {});
/** Live voice needs the server's speech service, so the user must have chosen it. */
export const liveChosen = () =>
  canLive && (cloudEnabled() || !!sarvam()) && prefs().live === "on";
/** Keep listening, across apps, until the user stops or ten minutes pass. */
export async function startLive(mode: LiveMode) {
  const token = await SecureStore.getItemAsync("token");
  if (!token || token.length < 32) throw Error("Check access token");
  // Keep a waiting question, so "yes" still answers it.
  interruptTurn();
  set({ live: "connecting", launched: undefined, notice: undefined });
  try {
    await native.startLive(endpoint, token, lang(), mode);
  } catch (e) {
    set({ live: undefined });
    throw e;
  }
}
/** The floating button was tapped over another app. Listen without leaving it. */
export async function talk() {
  set({ launched: undefined });
  try {
    if (!liveChosen()) throw Error("one command at a time");
    await startLive("voice");
  } catch {
    await native.front().catch(() => {});
  }
}
/** Someone spoke over Saathi. Go quiet but keep the question that is waiting. */
export function interruptTurn() {
  native.guide("");
  runs.cancel();
  native.stop();
  quiet();
  set({
    phase: useAssistant.getState().pending ? "Confirm" : "Idle",
    partial: "",
    speaking: false,
  });
}
let ending: string | undefined;
export function onLive({ action, text, language, overlap }: LiveEvent) {
  if (action !== "transcript")
    log("listening", {
      state: action,
      ...(action === "speechError" ? { problem: text, error: true } : {}),
    });
  if (action === "interrupt") interruptTurn();
  else if (action === "connecting") set({ live: "connecting" });
  else if (action === "live")
    set({
      live: text === "Screen" ? "screen" : text === "App" ? "app" : "live",
    });
  else if (action === "paused") {
    interruptTurn();
    set({ live: "paused" });
  } else if (action === "transcript")
    void submit(
      text,
      undefined,
      undefined,
      languages.find((v) => v === language),
      { overlap },
    );
  else if (action === "missed") set({ notice: trouble("NETWORK") });
  else if (action === "speechError") ending = liveTrouble(text);
  else if (action === "ended") {
    set({ live: undefined });
    interruptTurn();
    const problem = ending;
    ending = undefined;
    if (problem)
      reply(runs.start(), problem, useAssistant.getState().pending, true, true);
  }
}
function liveTrouble(code: string) {
  if (code === "network") return trouble("NETWORK");
  if (code === "limit")
    return words(
      "Today’s voice limit is used up. It resets tomorrow morning.",
      "आज की आवाज़ की सीमा पूरी हो गई। कल सुबह फिर चलेगी।",
      "আজকের ভয়েসের সীমা শেষ। কাল সকালে আবার চলবে।",
    );
  if (code === "token") return "Check your access token in Settings.";
  if (code === "setup") return "Voice is not set up on the server.";
  return words(
    "The microphone stopped. Tap to speak again.",
    "माइक बंद हो गया। फिर बोलने के लिए दबाएँ।",
    "মাইক বন্ধ হয়ে গেছে। আবার বলতে চাপুন।",
  );
}
export async function mic() {
  if (native.isLive()) {
    interruptTurn();
    return;
  }
  if (useAssistant.getState().phase === "Listening") {
    native.end();
    return;
  }
  const s = runs.start();
  native.guide("");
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
    if (code !== "STOPPED")
      log("mic", {
        problem: code ?? (e instanceof Error ? e.message : "unknown"),
        error: true,
      });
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
  ({
    whatsapp: "WhatsApp",
    youtube: "YouTube",
    maps: "Google Maps",
    playstore: "Play Store",
  })[app] ?? app.charAt(0).toUpperCase() + app.slice(1);
function summary({ p, contact, place }: Pending) {
  return [
    p.tool.replaceAll("_", " "),
    p.target,
    contact?.name,
    place?.address,
    p.detail,
    p.at ? new Date(p.at).toLocaleString() : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
const installIt =
  /^(?:(?:yes|haan|हाँ|हां|হ্যাঁ)[, ]+)?(?:(?:install|download)(?: it| this| now| karo| kar do)?|(?:isko |ise |इसे |इसको |এটা )?(?:install|download|इंस्टॉल|डाउनलोड|ইনস্টল|ডাউনলোড)(?: (?:karo|kar do|करो|कर दो|করো|করুন|করে দাও))?)(?: please)?[.!।]?$/i;
const agrees =
  /^(yes|yeah|yep|ok|okay|sure|haan|ha|ji|haan ji|theek hai|confirm|हाँ|हां|जी|हाँ जी|हां जी|ठीक है|হ্যাঁ|হ্যা|ঠিক আছে)( please)?[.!।]?$/i;
const endLive =
  /^(?:stop(?: (?:listening|sharing|talking|the session))?|(?:end|close) (?:the )?(?:session|sharing)|(?:sunna|सुनना) (?:band karo|बंद करो)|रुको|শোনা বন্ধ করো|বন্ধ করো)[.!।]?$/i;
/** The activity log never keeps what these are about. */
const personalTools: Tool[] = [
  ...phoneTools,
  "search_contacts",
  "create_reminder",
  "delete_reminder",
  "prepare_calendar_event",
  "prepare_uber_ride",
  "search_location",
  "speak_text",
];
const about = (p: Plan) => ({
  tool: p.tool,
  ...(p.target
    ? { target: personalTools.includes(p.tool) ? "[private]" : p.target }
    : {}),
});
const which = (list: Contact[]) =>
  words("Which one? ", "कौन सा? ", "কোনটি? ") +
  contactPrompt(list) +
  words(
    ". Say the name or number.",
    "। नाम या नंबर बोलिए।",
    "। নাম বা নম্বর বলুন।",
  );
export async function submit(
  input: string,
  selected?: Place,
  picked?: Contact,
  detected?: Language,
  live?: { overlap: boolean },
) {
  const text = input.trim();
  const gone = () => !!live && !native.liveListening();
  if (!text || gone()) return;
  const previous = useAssistant.getState().pending;
  if (live) {
    // Saathi's own voice can reach the microphone. Never act on it.
    const heard = key(text);
    const said = useAssistant
      .getState()
      .turns.filter((t) => t.role === "assistant")
      .slice(-2)
      .map((t) => key(t.text));
    if (
      heard === said.at(-1) ||
      (live.overlap &&
        heard.length >= 8 &&
        said.some((words) => words.includes(heard)))
    ) {
      log("ignored", { why: "sounded like Saathi" });
      return;
    }
    // A question read aloud can contain "yes". Wait for a clear, separate one.
    // Asking again by voice could hear itself, so only the button shows the hint.
    if (
      live.overlap &&
      previous &&
      (agrees.test(text) || installIt.test(text))
    ) {
      log("ignored", { why: "yes was spoken over the question" });
      native.guide(previous.step);
      return;
    }
  }
  const s = runs.start();
  native.guide("");
  native.stop();
  set({
    pending: undefined,
    spokenLanguage: detected ?? (previous ? lang() : undefined),
    speaking: false,
    partial: "",
    notice: undefined,
    apps: undefined,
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
      log("heard", { text: "[hidden]", refused: true });
      say("I cannot handle PINs, passwords, OTPs or payments.");
      return;
    }
    if (live && endLive.test(text)) {
      stop(true);
      await native.endLive();
      return;
    }
    const matched = local(text, lang());
    if (matched?.tool === "cancel_task") {
      stop();
      return;
    }
    // A name, address or message can be the answer to Saathi's own question.
    const personal =
      !!selected ||
      !!picked ||
      (!!matched && personalTools.includes(matched.tool)) ||
      (!matched &&
        !!previous &&
        !["confirm", "install"].includes(previous.step));
    log("heard", { text: personal ? "[private]" : text, live: !!live });
    if (matched) log("understood", { by: "phone", ...about(matched) });
    const yes = agrees.test(text);
    if (!selected && !picked && previous?.candidates && !matched) {
      const list = previous.candidates;
      picked =
        list[
          choiceIndex(
            text,
            list.map((c) => c.name),
          )
        ];
      if (!picked && (yes || text.split(/\s+/).length <= 2)) {
        say(which(list), previous);
        return;
      }
    }
    if (!selected && previous?.step === "choice" && !matched)
      selected =
        previous.places?.[
          choiceIndex(
            text,
            previous.places.map((v) => v.address),
          )
        ];
    if (!selected && !picked)
      turn(
        "you",
        text,
        !!previous || (!!matched && phoneTools.includes(matched.tool)),
      );
    if (previous?.step === "install" && (yes || installIt.test(text))) {
      phase("Performing");
      let name = "";
      // The store may still be loading its results.
      for (let i = 0; i < 4 && !name; i++) {
        if (i) await pause(800);
        check(s);
        name = await native.install(previous.p.target);
      }
      check(s);
      log("install", { pressed: !!name, ...(name ? {} : { error: true }) });
      if (name)
        say(
          words(
            "I pressed Install for " + name + ". Play Store will finish it.",
            name + " के लिए इंस्टॉल दबा दिया है। प्ले स्टोर बाकी काम करेगा।",
            name + " এর জন্য ইনস্টল চেপেছি। বাকিটা প্লে স্টোর করবে।",
          ),
        );
      else
        say(
          words(
            "I can’t see a free Install button for " +
              previous.p.target +
              ". Open its page in Play Store, then tap me and say install.",
            previous.p.target +
              " का मुफ़्त इंस्टॉल बटन नहीं दिखा। प्ले स्टोर में उसका पेज खोलें, फिर मुझे दबाकर इंस्टॉल बोलें।",
            previous.p.target +
              " এর ফ্রি ইনস্টল বোতাম পাইনি। প্লে স্টোরে তার পেজ খুলে আমাকে চেপে ইনস্টল বলুন।",
          ),
          previous,
        );
      return;
    }
    let pending: Pending | undefined;
    let approved = false;
    if (previous && previous.step === "confirm" && yes) {
      pending = previous;
      approved = true;
    } else if (previous && selected && previous.places?.includes(selected)) {
      pending = { ...previous, place: selected, step: "confirm" };
    } else if (previous && picked) {
      pending = {
        ...previous,
        contact: picked,
        candidates: undefined,
        step: "confirm",
      };
    } else if (
      previous &&
      (["destination", "body"].includes(previous.step) ||
        (previous.step === "contact" && text.split(/\s+/).length <= 4)) &&
      !matched
    ) {
      pending = {
        ...previous,
        candidates: undefined,
        p: {
          ...previous.p,
          ...(previous.step === "body" ? { detail: text } : { target: text }),
        },
      };
    } else if (matched) {
      pending = { p: matched, cloud: false, step: "confirm" };
    } else {
      if (!cloudEnabled()) {
        log("ai_off");
        say(
          canUseCloud
            ? words(
                "I need AI for that, and it is off. Turn on “AI answers and commands” in Settings.",
                "इसके लिए एआई चाहिए, जो बंद है। सेटिंग्स में “AI answers and commands” चालू करें।",
                "এর জন্য এআই লাগবে, সেটি বন্ধ আছে। সেটিংসে “AI answers and commands” চালু করুন।",
              )
            : words(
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
      const { context: history, task } = useAssistant.getState();
      const frame =
        live && server.vision ? await native.liveFrame() : undefined;
      check(s);
      if (gone()) return;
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
      const asked = Date.now();
      const { plan, mock: demo } = await textEngine.respond(
        {
          text,
          ...(frame ? { frame } : {}),
          ...(task && server.vision !== undefined ? { task } : {}),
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
      log("understood", {
        by: "ai",
        ...about(plan),
        ms: Date.now() - asked,
        ...(plan.tool === "answer" && !personal ? { text: plan.detail } : {}),
      });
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
      pending = { p: plan, cloud: true, step: "confirm", seen: !!frame };
      if (!["answer", "ask_clarification"].includes(plan.tool))
        set({ task: (plan.tool + " " + plan.target).trim().slice(0, 110) });
    }
    const p = pending.p;
    let decision = policy(p, pending.cloud);
    // Words inside a shared image could have shaped this action.
    if (
      pending.seen &&
      decision === "allow" &&
      ![
        "answer",
        "ask_clarification",
        "cancel_task",
        "stop_assistant",
      ].includes(p.tool)
    )
      decision = "confirm";
    log("decision", { result: approved ? "approved" : decision });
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
      if (live && p.tool === "stop_assistant") await native.endLive();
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
    if (phoneTools.includes(p.tool) || p.tool === "search_contacts") {
      if (!pending.contact) {
        const matches = await contactMatches(p.target);
        check(s);
        if (gone()) return;
        if (matches.length > 6) {
          say(
            words(
              "I found many people with that name. Say the full name.",
              "इस नाम के कई लोग मिले। पूरा नाम बोलिए।",
              "এই নামে অনেকে আছেন। পুরো নাম বলুন।",
            ),
            { ...pending, step: "contact" },
          );
          return;
        }
        if (matches.length > 1) {
          say(which(matches), {
            ...pending,
            step: "contact",
            candidates: matches,
          });
          return;
        }
        pending.contact = matches[0];
      }
      if (!pending.contact) {
        say(
          !p.target
            ? words("Who is this for?", "किसके लिए?", "কার জন্য?")
            : native.canReadContacts()
              ? words(
                  "I couldn’t find " + p.target + ". Say the full name.",
                  p.target + " नहीं मिला। पूरा नाम बोलिए।",
                  p.target + " পাইনি। পুরো নাম বলুন।",
                )
              : words(
                  "I don’t have a number for " +
                    p.target +
                    ". Allow Contacts or choose the number.",
                  p.target + " का नंबर नहीं है। कॉन्टैक्ट की अनुमति दें या नंबर चुनें।",
                  p.target + " এর নম্বর নেই। কন্ট্যাক্টের অনুমতি দিন বা নম্বর বাছুন।",
                ),
          { ...pending, step: "contact" },
        );
        return;
      }
      if (p.tool === "search_contacts") {
        say(pending.contact.name + " · " + pending.contact.value);
        return;
      }
      if (p.tool !== "open_dialer" && !p.detail.trim()) {
        say(
          words(
            "What should the message say?",
            "मैसेज में क्या लिखूँ?",
            "মেসেজে কী লিখব?",
          ),
          { ...pending, step: "body" },
        );
        return;
      }
    }
    if (decision === "clarify" && !pending.contact) {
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
      const places = await Promise.race([
        native.geocode(query),
        pause(12000).then((): Place[] => {
          throw Error("location");
        }),
      ]);
      check(s);
      if (!places.length) {
        say("No match. Give the destination with city.", {
          ...pending,
          step: "destination",
        });
        return;
      }
      if (places.length > 1) {
        say(
          words("Which place? ", "कौन सी जगह? ", "কোন জায়গা? ") +
            places.map((v, i) => i + 1 + ". " + v.address).join(". "),
          { ...pending, places, step: "choice" },
        );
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
    if (p.tool === "list_apps") {
      if (typeof native.installed !== "function") {
        say("Install the newest Saathi app to see your apps.");
        return;
      }
      const list = await native.installed();
      check(s);
      if (p.target) {
        const found = findApp(list, p.target);
        if (found) {
          say(
            words(
              "Yes, " + found.name + " is on this phone.",
              "हाँ, " + found.name + " इस फ़ोन में है।",
              "হ্যাঁ, " + found.name + " এই ফোনে আছে।",
            ),
          );
          return;
        }
        const name = title(appName(p.target));
        say(
          words(
            name + " is not on this phone. Shall I find it in Play Store?",
            name + " इस फ़ोन में नहीं है। प्ले स्टोर में खोजूँ?",
            name + " এই ফোনে নেই। প্লে স্টোরে খুঁজব?",
          ),
          {
            p: { ...p, tool: "install_app", detail: "", at: "" },
            cloud: false,
            step: "confirm",
          },
        );
        return;
      }
      const some = list
        .slice(0, 5)
        .map((x) => x.name)
        .join(", ");
      set({ apps: list });
      if (away()) open();
      say(
        words(
          `You have ${list.length} apps. Tap one to open it. The first few are ${some}.`,
          `आपके फ़ोन में ${list.length} ऐप हैं। खोलने के लिए दबाइए। पहले कुछ हैं ${some}।`,
          `আপনার ফোনে ${list.length}টি অ্যাপ আছে। খুলতে চাপুন। প্রথম কয়েকটি ${some}।`,
        ),
      );
      return;
    }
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
    if (accessTools.includes(p.tool)) {
      if (!native.connected()) {
        say("Enable optional accessibility in Settings first.");
        return;
      }
      if (!away()) {
        await native.leave();
        await pause(550);
      }
      check(s);
      const outcome = await native.assist(p.tool, lang());
      log("opened", {
        tool: p.tool,
        result: outcome,
        ...(outcome === "Requested" ? {} : { error: true }),
      });
      if (outcome !== "Requested") say("I can’t do that on this screen.");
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
    if (gone()) return;
    let status = await native.launch(
      guide ? "open_app" : p.tool,
      target,
      pending.place?.coords ?? p.detail,
      at,
    );
    // A development app built before this action can still open the store.
    if (status === "unsupported" && p.tool === "install_app") {
      await Linking.openURL(
        "market://search?q=" + encodeURIComponent(p.target) + "&c=apps",
      );
      status = "dispatched";
    }
    log("opened", {
      tool: p.tool,
      result: status,
      ...(status === "dispatched" ? {} : { error: true }),
    });
    check(s);
    if (status === "notification") {
      say(
        words(
          "Pull down your notifications and tap Open request.",
          "ऊपर से नोटिफ़िकेशन खींचकर ओपन रिक्वेस्ट दबाएँ।",
          "নোটিফিকেশন নামিয়ে ওপেন রিকোয়েস্ট চাপুন।",
        ),
      );
      native.guide("notification");
      return;
    }
    if (status === "country") {
      say(
        words(
          "WhatsApp needs the country code. Save this number with +91 first.",
          "व्हाट्सएप को देश का कोड चाहिए। नंबर +91 के साथ सेव करें।",
          "হোয়াটসঅ্যাপের জন্য দেশের কোড লাগবে। নম্বরটি +91 দিয়ে সেভ করুন।",
        ),
      );
      return;
    }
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
    if (
      p.tool === "install_app" &&
      native.connected() &&
      typeof native.install === "function"
    ) {
      say(
        live
          ? words(
              "Here is " + p.target + " in Play Store. Shall I install it?",
              "प्ले स्टोर में " + p.target + " देखिए। इंस्टॉल करूँ?",
              "প্লে স্টোরে " + p.target + " দেখুন। ইনস্টল করব?",
            )
          : words(
              "Here is " +
                p.target +
                " in Play Store. To install it, tap my button at the top and say yes.",
              "प्ले स्टोर में " +
                p.target +
                " देखिए। इंस्टॉल करने के लिए ऊपर मेरा बटन दबाकर हाँ बोलिए।",
              "প্লে স্টোরে " +
                p.target +
                " দেখুন। ইনস্টল করতে উপরে আমার বোতাম চেপে হ্যাঁ বলুন।",
            ),
        { p, cloud: false, step: "install" },
        false,
      );
      return;
    }
    if (p.tool === "install_app") {
      say(
        words(
          "Opening Play Store for " +
            p.target +
            ". Check the name, then tap Install.",
          "प्ले स्टोर में " + p.target + " खोज रहा हूँ। नाम देखकर इंस्टॉल दबाइए।",
          "প্লে স্টোরে " + p.target + " খুঁজছি। নাম দেখে ইনস্টল চাপুন।",
        ),
        undefined,
        false,
      );
      native.guide("store");
      return;
    }
    if (pending.contact) {
      say(
        p.tool === "open_dialer"
          ? words(
              "Check the number, then tap Call.",
              "नंबर देखकर कॉल दबाएँ।",
              "নম্বর দেখে কল চাপুন।",
            )
          : words(
              "Your message is ready. Check it, then tap Send.",
              "मैसेज तैयार है। पढ़कर भेजें दबाएँ।",
              "মেসেজ তৈরি। দেখে পাঠান চাপুন।",
            ),
        undefined,
        false,
      );
      native.guide(p.tool === "open_dialer" ? "call" : "send");
      return;
    }
    if (p.tool === "prepare_uber_ride") native.guide("ride");
    if (["create_alarm", "prepare_calendar_event"].includes(p.tool))
      native.guide("save");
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
      await pause(650);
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
    log("failed", {
      during: useAssistant.getState().phase,
      problem: e instanceof Error ? e.message : "unknown",
    });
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
/** Open the exact app tapped in the list. */
export async function openListed(app: App) {
  stop();
  const status = await native.launch("package", app.id, "", 0);
  if (status === "dispatched") set({ launched: true });
  else set({ notice: "Could not open " + app.name + "." });
}
