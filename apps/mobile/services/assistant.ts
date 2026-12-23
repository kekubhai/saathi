import { PermissionsAndroid, Platform } from "react-native";
import { choiceIndex, contactMatches, contactPrompt } from "./contacts";
import { quiet } from "./voice";
import { textEngine } from "./ai";
import {
  native,
  useMemory,
  db,
  serverAddress,
  pref,
  type Contact,
  type Place,
} from "./native";
import { languages, phoneTools, policy, reminderID, unsafe } from "./policy";
import { SentenceQueue } from "./stream";
import {
  useAssistant,
  set,
  runs,
  resetSession,
  phase,
  type Pending,
} from "./session";
export { useAssistant } from "./session";
const prefs = () => useMemory.getState().prefs;
const cloudEnabled = () => !!serverAddress(prefs()) && prefs().cloud === "on";
export const preferredLanguage = () =>
  languages.find((v) => v === prefs().language) ?? "en-IN";
export const lang = () =>
  useAssistant.getState().spokenLanguage ?? preferredLanguage();
export function words(en: string, hi: string, bn: string) {
  return lang() === "bn-IN" ? bn : lang() === "hi-IN" ? hi : en;
}
const rate = () => Number(prefs().rate ?? 1);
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
  resetSession(clear);
  native.guide("");
  native.stop();
  quiet();
}
function check(signal: AbortSignal) {
  if (signal.aborted) throw Error("cancelled");
}
export async function playback(text: string, signal = runs.start()) {
  if (signal.aborted) return;
  native.stop();
  set({ speaking: true });
  try {
    await native.speak(text, lang(), rate());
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
) {
  check(signal);
  turn("assistant", text, privateData);
  if (pending) {
    const needsAccess =
      pending.step === "contact" &&
      !pending.candidates &&
      !native.canReadContacts();
    native.guide(needsAccess ? "permission" : pending.step);
  } else if (error) native.guide("error");
  set({ pending });
  phase(error ? "Error" : pending ? "Confirm" : "Completed");
  void playback(text, signal).catch(() => {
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
    "Check the Saathi server address, token and internet connection in Settings.",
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
      reply(s, trouble(code), undefined, true, true);
      set({ offer });
      return;
    }
    reply(s, offline(), undefined, true, true);
  }
}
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
export async function submit(
  input: string,
  selected?: Place,
  picked?: Contact,
  live = false,
) {
  const text = input.trim();
  if (!text || (live && !native.liveListening())) return;
  const previous = useAssistant.getState().pending;
  const last = useAssistant.getState().turns.at(-1);
  if (
    live &&
    last?.role === "assistant" &&
    last.text.trim().toLowerCase() === text.toLowerCase()
  )
    return;
  const s = runs.start();
  native.guide("");
  native.stop();
  set({
    pending: undefined,
    spokenLanguage: previous ? lang() : undefined,
    speaking: false,
    partial: "",
    notice: undefined,
  });
  const say = (t: string, next?: Pending, personal = true) =>
    reply(s, t, next, personal);
  phase("Thinking");
  try {
    if (unsafe.test(text)) {
      say("I cannot handle PINs, passwords, OTPs or payments.");
      return;
    }
    // Confirmation and cancellation are device controls. Never let a model approve itself.
    if (
      live &&
      /^(stop( sharing| listening| the session)?|end (sharing|session)|रुको|বন্ধ করো)[.!।]?$/i.test(
        text,
      )
    ) {
      stop(true);
      await native.endLive();
      return;
    }
    if (
      /^(cancel( that| task)?|stop|no|नहीं|रुको|না|বন্ধ করো)[.!।]?$/i.test(text)
    ) {
      stop(true);
      return;
    }
    const yes =
      /^(yes|yeah|yep|ok|okay|sure|haan|ha|ji|haan ji|theek hai|confirm|हाँ|हां|जी|हाँ जी|हां जी|ठीक है|হ্যাঁ|হ্যা|ঠিক আছে)( please)?[.!।]?$/i.test(
        text,
      );
    if (
      !selected &&
      !picked &&
      previous?.step === "contact" &&
      previous.candidates?.length
    ) {
      const options = previous.candidates;
      const index = choiceIndex(
        text,
        options.map((c) => c.name),
      );
      picked = options[index];
      if (!picked && (text.trim().split(/\s+/).length <= 2 || yes)) {
        say(contactPrompt(options), previous);
        return;
      }
    }
    if (!selected && previous?.step === "choice" && previous.places) {
      selected =
        previous.places[
          choiceIndex(
            text,
            previous.places.map((p) => p.address),
          )
        ];
    }
    if (!selected && !picked) turn("you", text, true);
    let pending: Pending | undefined;
    let approved = false;
    if (previous && previous.step === "confirm" && yes) {
      pending = previous;
      approved = true;
    } else if (previous && selected && previous.places?.includes(selected)) {
      pending = { ...previous, place: selected, step: "confirm" };
    } else if (previous?.step === "contact" && picked) {
      pending = {
        ...previous,
        contact: picked,
        candidates: undefined,
        step: "confirm",
      };
    } else if (
      previous &&
      (["destination", "body"].includes(previous.step) ||
        (previous.step === "contact" &&
          !previous.candidates?.length &&
          text.split(/\s+/).length <= 3))
    ) {
      pending = {
        ...previous,
        p: {
          ...previous.p,
          ...(previous.step === "body" ? { detail: text } : { target: text }),
        },
      };
    } else {
      if (!cloudEnabled()) {
        say(
          words(
            "Connect your Saathi server and turn on AI in Assistant settings.",
            "सेटिंग्स में साथी सर्वर जोड़ें और AI चालू करें।",
            "সেটিংসে সাথী সার্ভার যোগ করে AI চালু করুন।",
          ),
        );
        return;
      }
      const task = useAssistant.getState().task;
      if (live) set({ task: text.slice(0, 110) });
      const frame = live ? await native.liveFrame() : undefined;
      check(s);
      if (live && !native.liveListening()) return;
      let spoken = "";
      const history = useAssistant.getState().context;
      const queue = new SentenceQueue(
        s,
        async (sentence) => {
          set({ speaking: true });
          try {
            await native.speak(sentence, lang(), rate());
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
      const { plan } = await textEngine.respond(
        {
          text,
          ...(frame ? { frame } : {}),
          ...(task ? { task } : {}),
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
          queue.push(sentence);
        },
      );
      check(s);
      if (plan.tool === "answer" && policy(plan, true) === "allow") {
        set({
          context: [...history, { question: text, answer: plan.detail }].slice(
            -2,
          ),
        });
        if (spoken) {
          turn("assistant", plan.detail, true);
          set({ partial: "", spokenLanguage: plan.language });
          phase("Completed");
          await queue.drain();
          check(s);
          set({ speaking: false });
          return;
        }
      }
      pending = { p: plan, cloud: true, step: "confirm" };
    }
    const p = pending.p;
    const decision = policy(p, pending.cloud);
    if (
      decision !== "deny" &&
      [
        "open_app",
        "search_play_store",
        "search_web",
        "search_youtube",
        "search_location",
      ].includes(p.tool)
    ) {
      set({ task: (p.tool + " " + p.target).slice(0, 110) });
    }
    if (decision === "deny") {
      say("For safety, please do that directly.");
      return;
    }
    if (p.tool === "answer") {
      set({ spokenLanguage: p.language });
      say(p.detail);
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
      );
      return;
    }
    if (phoneTools.includes(p.tool) || p.tool === "search_contacts") {
      if (!pending.contact) {
        const matches = await contactMatches(p.target);
        check(s);
        if (live && !native.liveListening()) return;
        if (matches.length > 6) {
          say("I found several matches. Say the full name.", {
            ...pending,
            step: "contact",
          });
          return;
        }
        if (matches.length > 1) {
          say(contactPrompt(matches), {
            ...pending,
            step: "contact",
            candidates: matches,
          });
          return;
        }
        pending.contact = matches[0];
      }
      if (!pending.contact) {
        const hint = !p.target
          ? "Who is this for?"
          : native.canReadContacts()
            ? "I couldn't find " + p.target + ". Try the full name."
            : "Enable Contacts in Saathi settings to find people by name, or use a saved alias.";
        say(hint, { ...pending, step: "contact" });
        return;
      }
      if (p.tool === "search_contacts") {
        say("Found " + pending.contact.name + ".");
        return;
      }
      if (p.tool !== "open_dialer" && !p.detail.trim()) {
        say("What should the message say?", { ...pending, step: "body" });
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
        say(
          "Which destination? " +
            places.map((place, i) => i + 1 + ". " + place.address).join(". "),
          { ...pending, places, step: "choice" },
        );
        return;
      }
      pending.place = places[0];
    }
    if (!approved && decision === "confirm") {
      say(
        summary(pending) +
          words(". Say yes or no.", "। हाँ या ना कहें।", "। হ্যাঁ বা না বলুন।"),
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
      if (!live && !(await notifyPermission())) {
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
    if (p.tool === "speak_text") {
      say(p.detail);
      return;
    }
    const target = pending.place?.address ?? pending.contact?.value ?? p.target;
    if (live && !native.liveListening()) return;
    const status = await native.launch(
      p.tool,
      target,
      pending.place?.coords ?? p.detail,
      at,
    );
    check(s);
    if (status === "notification") {
      native.guide("notification");
      say(
        "Tap Open request in the live notification. Allow display over other apps for automatic opening.",
      );
      return;
    }
    if (status === "country") {
      say(
        "Save this contact with the international country code for WhatsApp.",
      );
      return;
    }
    if (status !== "dispatched") {
      native.guide("error");
      say(
        p.tool === "open_app"
          ? "I couldn't find a unique installed app named " + target + "."
          : "No compatible app found for that.",
      );
      return;
    }
    set({ launched: true });
    if (pending.contact) {
      native.guide(p.tool === "open_dialer" ? "call" : "send");
      set({ task: (p.tool + " " + p.target).slice(0, 110) });
      say(
        p.tool === "open_dialer"
          ? words(
              "Check the number, then tap Call.",
              "नंबर देखकर कॉल दबाएँ।",
              "নম্বর দেখে কল চাপুন।",
            )
          : words(
              "Check the draft, then tap Send.",
              "मैसेज पढ़कर भेजें दबाएँ।",
              "খসড়া দেখে পাঠান চাপুন।",
            ),
      );
      return;
    }
    if (p.tool === "search_play_store") {
      native.guide("install");
      say(
        words(
          "Review " +
            target +
            " in Google Play and tap Install if it’s the right app.",
          "Google Play में " + target + " देखें और सही ऐप होने पर इंस्टॉल दबाएँ।",
          "Google Play-তে " + target + " দেখে সঠিক অ্যাপ হলে ইনস্টল চাপুন।",
        ),
      );
      return;
    }
    if (p.tool === "prepare_uber_ride") {
      native.guide("ride");
      say("Check the pickup, destination and fare in Uber before booking.");
    } else if (
      p.tool === "create_alarm" ||
      p.tool === "prepare_calendar_event"
    ) {
      native.guide("save");
      say("Check the time and tap Save in the app.");
    } else if (p.tool === "open_app") {
      say("Opening " + target + ".");
    } else {
      if (live) phase("Completed");
      else say("Request opened.");
    }
  } catch (e) {
    if (s.aborted) return;
    // A broken stream cannot keep speaking after the error or dispatch a tool.
    const recovery = runs.start();
    native.stop();
    set({ partial: "", speaking: false });
    reply(
      recovery,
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
