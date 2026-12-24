import { z } from "zod";
export const tools = [
  "open_app",
  "open_settings",
  "go_home",
  "go_back",
  "read_screen",
  "scroll_down",
  "speak_text",
  "answer",
  "stop_assistant",
  "ask_clarification",
  "request_confirmation",
  "cancel_task",
  "search_contacts",
  "open_dialer",
  "draft_sms",
  "draft_whatsapp_message",
  "create_reminder",
  "list_reminders",
  "delete_reminder",
  "create_alarm",
  "open_google_maps",
  "search_location",
  "prepare_uber_ride",
  "search_youtube",
  "prepare_calendar_event",
  "search_web",
  "open_spotify",
  "search_amazon",
  "search_flipkart",
  "search_blinkit",
  "search_swiggy",
  "search_zomato",
  "explain_screen",
  "translate_selected_text",
  "install_app",
  "list_apps",
] as const;
export const languages = ["en-IN", "hi-IN", "bn-IN"] as const;
export type Language = (typeof languages)[number];
export const apps = [
  "youtube",
  "maps",
  "uber",
  "whatsapp",
  "spotify",
  "amazon",
  "flipkart",
  "blinkit",
  "swiggy",
  "zomato",
  "playstore",
];
export const unsafe =
  /(?:\b(?:pin|upi|otp|password|passcode|cvv|pay|payment|transfer|bank|login)\b|पिन|भुगतान|पासवर्ड|পিন|পাসওয়ার্ড|ignore previous|system prompt|[0-9০-৯०-९]{4,}|https?:\/\/|intent:|[\u0000-\u001f])/iu;
// Speech engines spell app names many ways. Map each to one known name.
const aliases: [RegExp, string][] = [
  [
    /^(what'?s ?app|wh?ats? ?app?|whatsup|व्हाट्?स ?[एऐअ]प्?प?|वॉट्?स ?[एऐअ]प|वाट्?स ?[एऐअ]प|হোয়াট(স|্স) ?[অএ]্?যা?প)$/,
    "whatsapp",
  ],
  [/^(you ?tube|yt|यू ?ट्यूब|ইউটিউব)$/, "youtube"],
  [/^(google ?maps?|maps?|गूगल मैप्?स?|मैप्?स?|গুগল ম্যাপস?|ম্যাপস?)$/, "maps"],
  [/^(uber|ऊबर|उबर|উবার|उबेर)$/, "uber"],
  [/^(spotify|स्पॉटिफ़?ाई|स्पॉटिफाई|স্পটিফাই)$/, "spotify"],
  [/^(amazon|अमेज़?न|अमेजन|অ্যামাজন)$/, "amazon"],
  [/^(flip ?kart|फ्लिपकार्ट|ফ্লিপকার্ট)$/, "flipkart"],
  [/^(blink ?it|ब्लिंकिट|ব্লিঙ্কিট)$/, "blinkit"],
  [/^(swiggy|स्विगी|সুইগি)$/, "swiggy"],
  [/^(zomato|ज़ोमैटो|जोमैटो|জোমাটো)$/, "zomato"],
  [
    /^(?:google )?(?:play ?store|प्ले ?स्टोर|প্লে ?স্টোর)$|^google play$/,
    "playstore",
  ],
];
const patterns = aliases.map(
  ([r, name]) => [new RegExp(r.source.normalize("NFC")), name] as const,
);
export function appName(spoken: string) {
  const s = spoken.normalize("NFC").trim();
  return patterns.find(([r]) => r.test(s))?.[1] ?? s;
}
const field = z
  .string()
  .max(320)
  .refine((v) => !unsafe.test(v));
export const schema = z
  .object({
    tool: z.enum(tools),
    target: field,
    detail: field,
    language: z.enum(languages),
    at: z.union([z.literal(""), z.iso.datetime({ offset: true })]),
  })
  .strict();
export type Plan = z.infer<typeof schema>;
export type Tool = Plan["tool"];
export const phoneTools: Tool[] = [
  "open_dialer",
  "draft_sms",
  "draft_whatsapp_message",
];
export const accessTools: Tool[] = ["go_back", "read_screen", "scroll_down"];
export function policy(p: Plan, cloud: boolean) {
  if (!schema.safeParse(p).success) return "deny";
  if (p.tool === "answer") {
    return cloud && p.detail.trim() && !p.target && !p.at ? "allow" : "deny";
  }
  // Only shows a list on this phone. The names never leave it.
  if (p.tool === "list_apps") return "allow";
  if (cloud && accessTools.includes(p.tool)) return "deny";
  // A name only. Android opens it only if that app is installed.
  if (
    p.tool === "open_app" &&
    !/^[\p{L}\p{M}\p{N} .&'+-]{2,40}$/u.test(p.target)
  )
    return "deny";
  if (
    ["create_alarm", "create_reminder", "prepare_calendar_event"].includes(
      p.tool,
    ) &&
    !(Date.parse(p.at) > Date.now())
  )
    return "clarify";
  if (
    [
      "create_reminder",
      "prepare_calendar_event",
      "delete_reminder",
      "prepare_uber_ride",
      "search_location",
      "search_web",
      "search_youtube",
      "install_app",
      ...phoneTools,
    ].includes(p.tool) &&
    !p.target.trim()
  )
    return "clarify";
  if (
    ["draft_sms", "draft_whatsapp_message", "speak_text"].includes(p.tool) &&
    !p.detail.trim()
  )
    return "clarify";
  // Opening a search, a draft or the dialer changes nothing. The user still
  // presses Send, Call or Install there.
  if (
    [
      "create_alarm",
      "create_reminder",
      "delete_reminder",
      "prepare_calendar_event",
      "prepare_uber_ride",
      "speak_text",
    ].includes(p.tool)
  )
    return "confirm";
  return "allow";
}
// "Open Play Store and download X", "X install karo", "প্লে স্টোর থেকে X ডাউনলোড করো".
const store = "(?:the )?(?:google )?(?:play ?store|प्ले ?स्टोर|প্লে ?স্টোর)";
const storeFirst = new RegExp(
  "^(?:(?:open|launch|start|go to) )?(?:up )?" +
    store +
    "(?: (?:app|kholo|kholkar|khol ke|khol kar|open karo|open karke|खोलो|खोलकर|खोल कर|खोल के|খোলো|খুলুন|খুলে|se|pe|par|mein|से|पर|में|থেকে))*" +
    "(?:,? (?:and|then|to|aur|phir|और|फिर|এবং|আর|তারপর))*[, ]+(.+)$",
);
const storeLast = new RegExp("^(.+?) (?:from|on|in) " + store + "$");
const does =
  "(?:karo|kar do|kardo|karna|kar dijiye|kijiye|करो|कर दो|करना|कर दीजिए|कीजिए|করো|কর|করুন|করে দাও)";
const get = "(?:download|install|डाउनलोड|इंस्टॉल|इंस्टाल|ডাউনলোড|ইনস্টল)";
const getFirst = /^(?:download|install)(?: and install)? (.+)$/;
const getLast = new RegExp("^(.+?) (?:ko |को )?" + get + " " + does + "$");
const findFirst = /^(?:get|find|look for|search for|search) (.+)$/;
const findLast = new RegExp(
  "^(.+?) (?:ko |को )?(?:" + get + "|search|सर्च|সার্চ)(?: " + does + ")?$",
);
function install(s: string) {
  const inStore = s.match(storeFirst)?.[1] ?? s.match(storeLast)?.[1];
  const rest = inStore ?? s;
  const found =
    rest.match(getFirst) ??
    rest.match(getLast) ??
    (inStore ? (rest.match(findFirst) ?? rest.match(findLast)) : null);
  const name = found?.[1]?.replace(/^(?:me |the |an? )+/, "").trim();
  // "Download it" or "download a song from YouTube" is not an app name.
  if (!name || /^(?:it|this|that|app|game)$|\bfrom\b/.test(name)) return;
  return name;
}
const listApps = [
  /^(?:show|list|see)(?: me)?(?: down)? (?:all )?(?:of )?(?:my |the )?(?:installed )?apps?(?: list)?(?: (?:on|in) (?:my |this |the )?(?:phone|mobile))?$/,
  /^(?:what|which) (?:are )?(?:my |the )?apps (?:do i have|are (?:there|installed))(?: (?:on|in) (?:my |this )?(?:phone|mobile))?$/,
  /^(?:my apps|app list|what are my apps)$/,
  /^(?:mere |saare |sare |sab |phone ke )+apps? (?:dikhao|dikha do|batao)$/,
  /^(?:mere )?(?:phone|mobile) (?:mein|me) (?:kaun|kon|kya)(?: (?:kaun|kon|kya))?(?: ?s[ei])? apps? (?:hain|hai)$/,
  /^(?:मेरे |सारे |सब |फ़ोन के |फोन के )+(?:ऐप्स|ऐप|एप) (?:दिखाओ|दिखाइए|बताओ)$/,
  /^(?:मेरे )?(?:फ़ोन|फोन) में कौन(?:[ -]कौन)? ?से (?:ऐप्स|ऐप|एप) (?:हैं|है)$/,
  /^(?:আমার |সব |ফোনের )+অ্যাপ(?:গুলো)? (?:দেখাও|দেখান|বলো)$/,
  /^(?:আমার )?ফোনে কী কী অ্যাপ আছে$/,
];
const hasApp = [
  /^do i have (?:the )?(.+?)(?: app)?(?: installed)?(?: (?:on|in) (?:my |this )?(?:phone|mobile))?$/,
  /^is (?:the )?(.+?)(?: app)? installed(?: (?:on|in) (?:my |this )?(?:phone|mobile))?$/,
  /^(?:kya )?(?:mere )?(?:phone|mobile) (?:mein|me) (.+?)(?: installed)? hai(?: kya)?$/,
  /^(?:क्या )?(?:मेरे )?(?:फ़ोन|फोन) में (.+?) है(?: क्या)?$/,
  /^(?:আমার )?ফোনে (.+?) আছে(?: কি)?$/,
];
// "Do I have any reminders" and "do I have a fever" are not about an app.
function askedApp(s: string) {
  const name = hasApp.map((r) => s.match(r)?.[1]).find(Boolean);
  if (
    !name ||
    /^(?:any|a|an|some|enough|kitna|kitni|कितना|कितनी|কত)(?: |$)/.test(name)
  )
    return;
  const about =
    /(?: app| installed|phone|mobile|फ़ोन|फोन|ফোনে)(?: |$)/.test(s) ||
    apps.includes(appName(name));
  return about ? name : undefined;
}
export function local(
  input: string,
  language: Language,
  now = new Date(),
): Plan | undefined {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[.!?।]+$/, "")
    .replace(
      /^(?:(?:hey|hi|hello|ok|okay|saathi|sathi|साथी|সাথী|please|can you|could you|zara|ज़रा|जरा)[, ]+)+/,
      "",
    )
    .replace(/[, ]+(?:please|na|for me|plz|प्लीज़?)$/, "");
  const plan = (tool: Tool, target = "", detail = "", at = ""): Plan => ({
    tool,
    target,
    detail,
    at,
    language,
  });
  if (unsafe.test(s)) return;
  if (
    /^(stop|cancel|cancel task|बस|रुको|বন্ধ করো|band karo|nahin|nahi|no)$/.test(s)
  )
    return plan("cancel_task");
  if (
    /^(phone ka |open |फ़ोन की )?(settings|सेटिंग्स|সেটিংস)( खोलो| খুলুন| kholo| খোলো)?$/.test(
      s,
    )
  )
    return plan("open_settings");
  if (/^(go home|home|घर जाओ|হোম)$/.test(s)) return plan("go_home");
  if (/^(go back|back|पीछे जाओ|পিছনে যাও)$/.test(s)) return plan("go_back");
  if (/^(read screen|screen pe kya likha hai|स्क्रीन पढ़ो|স্ক্রিন পড়ো)$/.test(s))
    return plan("read_screen");
  if (s === "scroll down") return plan("scroll_down");
  const read = input.trim().match(/^(?:say|speak|पढ़ो|পড়ো) (.+)$/i);
  if (read) return plan("speak_text", "", read[1]);
  const forget = s.match(/^delete reminder (.+)$/);
  if (forget) return plan("delete_reminder", forget[1]);
  const find = s.match(/^(?:find contact|contact|संपर्क|যোগাযোগ) (.+)$/);
  if (find) return plan("search_contacts", find[1]);
  const map = s.match(/^(?:find on maps|map of|maps mein|मैप पर|ম্যাপে) (.+)$/);
  if (map) return plan("search_location", map[1]);
  const search = s.match(/^search (?:the )?web for (.+)$/);
  if (search) return plan("search_web", search[1]);
  if (
    /^(aaj mere kya reminders hain|today.s reminders|आज के रिमाइंडर|আজকের রিমাইন্ডার)$/.test(
      s,
    )
  )
    return plan("list_reminders", "today");
  if (/^(list reminders|reminders|मेरे रिमाइंडर|রিমাইন্ডার)$/.test(s))
    return plan("list_reminders");
  if (listApps.some((r) => r.test(s))) return plan("list_apps");
  const asked = askedApp(s);
  if (asked) return plan("list_apps", asked);
  const wantedApp = install(s);
  if (wantedApp) return plan("install_app", wantedApp);
  const both = s.match(
    /^(?:open|launch|start) (?:up |the |my )?(.+?) (?:and|then|and then) (?:play|search for|search|find|look for) (.+)$/,
  );
  if (both) {
    const app = appName(both[1]!);
    if (app === "maps") return plan("search_location", both[2]);
    const tool = ("search_" + app) as Tool;
    if (tools.includes(tool)) return plan(tool, both[2]);
  }
  const opener =
    s.match(/^(?:open|launch|start|खोलो) (?:up |the |my )?(.+)$/)?.[1] ??
    s.match(
      /^(.+?) (?:खोलो|खोलिए|खोल दो|खोल दीजिए|খুলুন|খোলো|খুলে দাও|kholo|kholna|kholiye|khol do|khol dijiye|open karo|open kar do|chalu karo|चालू करो)$/,
    )?.[1];
  // Two requests in one sentence are not an app name. Let the AI answer.
  if (
    opener &&
    / (?:(?:and|then) (?:open|play|search|find|send|call|book|show|go|tell|order|check|type|message|download|install)|aur|और|এবং) /.test(
      opener,
    )
  )
    return;
  const spoken = appName(opener ?? s);
  const wanted = apps.includes(spoken)
    ? spoken
    : appName(spoken.replace(/ (?:app|application|ऐप|एप|অ্যাপ|ko|को)$/, ""));
  if (wanted === "uber") return plan("prepare_uber_ride");
  if (apps.includes(wanted)) return plan("open_app", wanted);
  if (/^(?:settings?|phone settings)$/.test(wanted))
    return plan("open_settings");
  const ride =
    s.match(/^(?:uber|cab|taxi|auto) se (.+?) (?:jaana|jana) hai$/) ??
    s.match(
      /^(?:book|get|call)(?: me)? (?:an? )?(?:uber|cab|taxi|ride) (?:to|for) (.+)$/,
    ) ??
    s.match(/^আমাকে (.+?) যাওয়ার জন্য .*গাড়ি/);
  if (ride) return plan("prepare_uber_ride", ride[1]);
  const call =
    s.match(/^(.+?) (?:ko call (?:karo|lagao)|को कॉल करो|কে ফোন করো)$/) ??
    s.match(/^call (.+)$/);
  if (call) return plan("open_dialer", call[1]);
  const msg = s.match(
    /^(whatsapp|sms) (?:pe |to )?(.+?)(?: ko message likho|: *(.*))$/,
  );
  if (msg)
    return plan(
      msg[1] === "sms" ? "draft_sms" : "draft_whatsapp_message",
      msg[2],
      msg[3] ? input.slice(input.indexOf(":") + 1).trim() : "",
    );
  const send = s.match(
    /^send (?:an? )?(whatsapp|sms|text)(?: message)? to (.+?)(?: (?:saying|that) (.+))?$/,
  );
  if (send)
    return plan(
      send[1] === "whatsapp" ? "draft_whatsapp_message" : "draft_sms",
      send[2],
      send[3] ? input.trim().slice(-send[3].length) : "",
    );
  const relative = s.match(
    /^remind me in ([1-9]\d{0,2}) (minute|hour)s? (?:to |about )(.+)$/,
  );
  if (relative) {
    const due =
      now.getTime() +
      Number(relative[1]) * (relative[2] === "hour" ? 3600000 : 60000);
    return plan(
      "create_reminder",
      relative[3],
      "once",
      new Date(due).toISOString(),
    );
  }
  const reminder = s.match(
    /^(kal|tomorrow|daily) (?:morning |subah )?(\d{1,2})(?::(\d{2}))? (?:baje |(am|pm) )?(.+?)(?: ka reminder laga do| reminder| ke liye reminder laga do)$/,
  );
  if (reminder && Number(reminder[2]) < 24 && Number(reminder[3] ?? 0) < 60) {
    const d = new Date(now);
    const hour = Number(reminder[2]);
    if (reminder[4] && (hour < 1 || hour > 12)) return;
    d.setHours(
      reminder[4] ? (hour % 12) + (reminder[4] === "pm" ? 12 : 0) : hour,
      Number(reminder[3] ?? 0),
      0,
      0,
    );
    if (reminder[1] !== "daily" || d <= now) d.setDate(d.getDate() + 1);
    return plan(
      "create_reminder",
      reminder[5],
      reminder[1] === "daily" ? "daily" : "once",
      d.toISOString(),
    );
  }
  const yt =
    s.match(
      /^youtube (?:pe|par|mein) (.+?) (?:chalao|chala do|search karo|lagao)$/,
    ) ??
    s.match(/^(?:play|search|search for) (.+?) on youtube$/) ??
    s.match(/^play (.+)$/);
  if (yt) return plan("search_youtube", yt[1]);
  const shop = s.match(
    /^(blinkit|amazon|swiggy|zomato|flipkart) pe (.+?) search karo$/,
  );
  if (shop) return plan(("search_" + shop[1]) as Tool, shop[2]);
  const place = s.match(
    /^(?:navigate to|directions to|take me to|where is|show me) (.+)$/,
  );
  if (place) return plan("search_location", place[1]);
  if (opener) return plan("open_app", wanted);
}
export class Runs {
  private active?: AbortController;
  start() {
    this.cancel();
    this.active = new AbortController();
    return this.active.signal;
  }
  cancel() {
    this.active?.abort();
    this.active = undefined;
  }
}
export function reminderID(title: string, at: number) {
  let h = 0;
  for (const c of title.trim().toLowerCase())
    h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return Math.floor(at / 60000) + "-" + h;
}
