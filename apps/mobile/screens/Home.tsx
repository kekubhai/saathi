import React, { useEffect, useState } from "react";
import {
  Alert,
  PermissionsAndroid,
  Platform,
  AppState,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  View,
  useColorScheme,
  BackHandler,
  Image,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { useQuery } from "@tanstack/react-query";
import {
  Button,
  Field,
  Label,
  styles as st,
  Theme,
  day,
  night,
} from "../components/Controls";
import {
  Stage,
  Mascot,
  Display,
  type Chip,
  type Mood,
} from "../components/Stage";
import { SessionControls } from "../components/SessionControls";
import { VoiceNotch } from "../components/VoiceNotch";
import { useVoice } from "../services/voice";
import {
  canLive,
  canUseCloud,
  config,
  db,
  native,
  outdated,
  pref,
  useMemory,
  type LiveMode,
} from "../services/native";
import {
  preferredLanguage,
  allowOnline,
  mic,
  notifyPermission,
  liveChosen,
  onLive,
  startLive,
  openListed,
  playback,
  stop,
  submit,
  talk,
  useAssistant,
  words,
} from "../services/assistant";
import { contactLabel } from "../services/contacts";
import { unsafe } from "../services/policy";
import { sarvam } from "../services/sarvam";
import { clearLog } from "../services/log";

const name = Constants.expoConfig?.name ?? "Saathi";
const headerButton = {
  width: 48,
  height: 48,
  justifyContent: "center",
  alignItems: "center",
} as const;
const sections = ["Family", "Reminders", "Memory", "Settings"] as const;
const disclosure =
  "Android calls this an Accessibility service. It lets Saathi press Install in Play Store for a free app you name, after you say yes. It can also read a supported screen aloud, scroll or go back when you ask. To do that it can see which app is open and the text on screen. Nothing on screen is saved or shared. You can turn it off at any time.";
const overlayInfo =
  "Android will ask to let Saathi display over other apps. This shows one small button on top of other apps while your phone is unlocked. It cannot read your screen. Tap it to talk, tap again to stop, or hold it to hide it. You can turn it off at any time.";
type Page = "Home" | (typeof sections)[number];
function attempt(fn: () => Promise<unknown>) {
  void fn().catch(() =>
    Alert.alert(
      "Could not complete that",
      "Check permissions, connection and entered details.",
    ),
  );
}
function ask(title: string, body: string, fn: () => Promise<unknown>) {
  Alert.alert(title, body, [
    { text: "Cancel", style: "cancel" },
    { text: "Continue", onPress: () => attempt(fn) },
  ]);
}
export default function Home() {
  const { prefs: p, contacts, places, history, reminders } = useMemory();
  const {
    phase,
    pending,
    turns,
    notice,
    offer,
    speaking,
    partial,
    apps,
    live,
  } = useAssistant();
  const heard = useVoice((s) => s.heard);
  const [page, go] = useState<Page>("Home");
  const [ready, loaded] = useState(false);
  const [panel, show] = useState<"type" | "actions" | "language" | null>(null);
  const conversation = React.useRef<ScrollView>(null);
  const [expanded, expand] = useState(false);
  const [input, write] = useState("");
  const [alias, setAlias] = useState("");
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  const [notch, setNotch] = useState(false);
  const [readContacts, setReadContacts] = useState(false);
  const [sharing, selectSharing] = useState<LiveMode>("voice");
  const listen = React.useRef<() => void>(() => void mic());
  const [connected, setConnected] = useState(false);
  const mode = useColorScheme();
  const c =
    (p.theme ?? "auto") === "auto"
      ? mode === "dark"
        ? night
        : day
      : p.theme === "dark"
        ? night
        : day;
  const cloud = canUseCloud && p.cloud === "on";
  const online = cloud || !!sarvam();
  const server = useQuery({
    queryKey: ["config"],
    queryFn: config,
    enabled: online,
  });
  const welcome = !p.setup;
  // Listen continuously only when the server can turn speech into text.
  const liveReady =
    canLive && online && !!server.data?.speech && !server.isError;
  const canShare =
    liveReady && !!server.data?.vision && Number(Platform.Version) >= 34;
  async function showNotch() {
    if (!(await notifyPermission())) {
      Alert.alert(
        "Notifications are off",
        "Allow notifications so the button always has a visible Stop.",
      );
      return;
    }
    if (!native.canOverlay()) {
      await pref("notch", "wanted");
      await native.launch("overlay", "", "", 0);
      return;
    }
    await native.setNotch(true, p.reduce === "on");
    setNotch(true);
    await pref("notch", "on");
  }
  async function hideNotch() {
    await native.setNotch(false, true);
    setNotch(false);
    await pref("notch", "later");
  }
  async function allowContacts() {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
    );
    setReadContacts(result === "granted");
    if (result === "never_ask_again")
      await native.launch("permissions", "", "", 0);
    const waiting = useAssistant.getState().pending;
    if (result === "granted" && waiting?.step === "contact" && waiting.p.target)
      await submit(waiting.p.target);
  }
  async function begin(mode: LiveMode) {
    const granted =
      (await notifyPermission()) &&
      (await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      )) === "granted";
    if (!granted) {
      Alert.alert("Allow notifications and the microphone to start.");
      return;
    }
    navigate("Home");
    try {
      await startLive(mode);
    } catch {
      // Live voice is unavailable, so take one command instead.
      await mic();
    }
  }
  function startVoice(mode: LiveMode) {
    if (native.isLive()) return;
    if (mode === "voice" && liveChosen()) {
      attempt(() => begin(mode));
      return;
    }
    ask(
      mode === "screen"
        ? "Share your whole screen?"
        : mode === "app"
          ? "Share one app?"
          : words("Keep listening?", "सुनता रहूँ?", "শুনতে থাকব?"),
      (mode === "screen"
        ? "Each request can send a picture of whatever is on your screen to your AI provider, including notifications and private messages. Avoid passwords and banking. "
        : mode === "app"
          ? "Choose one app in Android, come back to Saathi once, then open that app. Each request can send a picture of that app to your AI provider. "
          : "") +
        words(
          "I will listen for up to 10 minutes, also while you use other apps. When you speak, that recording goes to your server and Sarvam to become text. Silence is not sent. Tap my button or say “stop listening” to end.",
          "मैं 10 मिनट तक सुनूँगा, दूसरे ऐप में भी। आपकी आवाज़ आपके सर्वर और सर्वम को जाएगी। रोकने के लिए मेरा बटन दबाएँ या “रुको” कहें।",
          "আমি ১০ মিনিট পর্যন্ত শুনব, অন্য অ্যাপেও। আপনার কথা আপনার সার্ভার আর সর্বমে যাবে। থামাতে আমার বোতাম চাপুন বা “বন্ধ করো” বলুন।",
        ),
      async () => {
        if (mode === "voice") await pref("live", "on");
        await begin(mode);
      },
    );
  }
  function talkNow() {
    if (live) attempt(() => native.endLive());
    else if (liveReady && p.live !== "off") startVoice("voice");
    else void mic();
  }
  listen.current = () => {
    // Read saved choices directly. This can run before the first render has them.
    if (liveChosen() || (liveReady && p.live !== "off")) startVoice("voice");
    else void mic();
  };
  function save(key: string, value: string) {
    if (["language", "cloud", "online", "sarvam", "live"].includes(key)) {
      if (native.isLive()) attempt(() => native.endLive());
      stop(true);
    }
    if (notch && key === "reduce")
      attempt(() => native.setNotch(true, value === "on"));
    attempt(() => pref(key, value));
  }
  function navigate(to: Page) {
    show(null);
    go(to);
    expand(false);
    setAlias("");
    setAddress("");
    setToken("");
  }
  useEffect(() => {
    function refresh() {
      setConnected(native.connected());
      setReadContacts(native.canReadContacts());
      setNotch(native.notchRunning());
      attempt(async () => {
        await db();
        loaded(true);
        // The user asked for the button and has allowed it, or the phone restarted.
        const saved = useMemory.getState().prefs;
        if (
          ["wanted", "on"].includes(saved.notch ?? "") &&
          native.canOverlay() &&
          !native.notchRunning()
        )
          try {
            await native.setNotch(true, saved.reduce === "on");
            setNotch(true);
            if (saved.notch !== "on") await pref("notch", "on");
          } catch {
            // Notifications are off. The setup card stays on screen.
          }
        if (
          AppState.currentState === "active" &&
          useMemory.getState().prefs.setup &&
          native.takeTap()
        ) {
          navigate("Home");
          listen.current();
        }
      });
    }
    refresh();
    const a = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      if (useAssistant.getState().launched && !native.isLive()) stop(true);
      refresh();
    });
    const focus = AppState.addEventListener("focus", refresh);
    const v = native.addListener("voice", (e) =>
      useVoice.setState(
        e.text === undefined ? { level: e.level ?? 0 } : { heard: e.text },
      ),
    );
    const session = native.addListener("live", onLive);
    const b = native.addListener("command", (e) => {
      if (e.action === "stop") stop();
      else if (e.action === "talk") {
        if (useMemory.getState().prefs.setup) void talk();
      } else if (AppState.currentState === "active") refresh();
    });
    return () => {
      a.remove();
      focus.remove();
      session.remove();
      b.remove();
      v.remove();
    };
  }, []);
  useEffect(() => {
    const b = BackHandler.addEventListener("hardwareBackPress", () => {
      const busy = useAssistant.getState().phase !== "Idle";
      if (expanded) {
        expand(false);
        return true;
      }
      if (page === "Home" && !busy) return false;
      if (page === "Home") stop(true);
      navigate("Home");
      return true;
    });
    return () => b.remove();
  }, [page, expanded]);
  function send() {
    show(null);
    write("");
    void submit(input);
  }
  function choose(
    key: string,
    options: Record<string, string>,
    fallback: string,
  ) {
    return (
      <View style={st.row}>
        {Object.entries(options).map(([v, label]) => (
          <Button
            key={v}
            active={(p[key] ?? fallback) === v}
            label={label}
            press={() => save(key, v)}
          />
        ))}
      </View>
    );
  }
  function toggle(title: string, key: string, defaultOn = false) {
    const on = (p[key] ?? (defaultOn ? "on" : "off")) === "on";
    return (
      <Button
        label={title + (on ? " · On" : " · Off")}
        active={on}
        press={() => save(key, on ? "off" : "on")}
      />
    );
  }
  function remove(op: string, id: string) {
    ask("Remove this item?", id, () => db(op, { id }));
  }
  const setup = (
    <>
      <Label bold>What should I call you?</Label>
      <Field
        placeholder="Your name (optional)"
        defaultValue={p.name}
        maxLength={40}
        onChangeText={(v) => save("name", v)}
      />
      <Label bold>Language · भाषा · ভাষা</Label>
      {choose(
        "language",
        { "en-IN": "English", "hi-IN": "हिन्दी / Hinglish", "bn-IN": "বাংলা" },
        "en-IN",
      )}
      <Label bold>Speaking speed</Label>
      {choose(
        "rate",
        { "0.8": "Slower", "1": "Regular", "1.2": "Faster" },
        "1",
      )}
      {canUseCloud ? (
        <>
          <Label bold>AI assistant</Label>
          <Label muted>
            With AI on, questions and unmatched commands go to your server and
            AI provider as text with up to two recent AI exchanges. Close clears
            this context. Known commands stay local. Never share private codes.
          </Label>
          {toggle("AI answers and commands", "cloud")}
          <Label bold>Voice</Label>
          {choose(
            "sarvam",
            {
              off: "Phone voice",
              shubh: "Sarvam · Shubh",
              ritu: "Sarvam · Ritu",
            },
            "off",
          )}
          <Label muted>
            Sarvam is built for Indian languages, including Hindi and Bengali.
            When you choose it, your voice recording goes to your server and
            Sarvam each time you tap the mic. It also reads out AI answers and
            short status messages. Contacts, addresses, reminders and screen
            text are read by your phone’s own voice.
          </Label>
        </>
      ) : (
        <Label muted>
          This build works on your phone without a server. Tap a shortcut or
          type a command. Voice stays on the phone when offline speech is
          installed. Otherwise I ask before using the phone’s speech service.
        </Label>
      )}
      {cloud && (
        <Label bold>
          {server.data?.mock
            ? "Demo mode · No live AI"
            : server.data
              ? server.data.reasoning === ""
                ? "AI answers are not set up on the server"
                : "AI provider · " + (server.data.reasoning ?? "configured")
              : server.isError
                ? "AI unavailable · Check server and token"
                : "Checking AI connection…"}
        </Label>
      )}
      {sarvam() && server.data?.speech === false && (
        <Label bold>Sarvam is not set up on the server</Label>
      )}
      {canLive && (
        <>
          <Label bold>When you tap the mic</Label>
          {choose(
            "live",
            { on: "Keep listening", off: "One command at a time" },
            "on",
          )}
          <Label muted>
            Keep listening lasts up to 10 minutes and works over other apps.
            When you speak, that recording goes to your server and Sarvam.
            Silence is not sent. Each sentence counts towards your daily limit.
          </Label>
        </>
      )}
      <Label muted>
        Offline speech needs an installed language pack. The optional phone
        speech service may send audio to its provider.
      </Label>
      {toggle("Use phone speech service", "online")}
      {toggle("Reduce animation", "reduce")}
    </>
  );
  function reminder(r: (typeof reminders)[number]) {
    return (
      <View key={r.id} style={[st.sheet, { backgroundColor: c.paper }]}>
        <Label bold>{r.title}</Label>
        <Label muted>
          {new Date(r.at).toLocaleString()} · {r.status} · {r.repeat}
        </Label>
        {page === "Reminders" && (
          <View style={st.row}>
            <Button
              label="Snooze 10 min"
              press={() =>
                ask("Move reminder?", r.title, async () => {
                  if (!(await notifyPermission())) throw Error();
                  await db("snooze", { id: r.id, at: Date.now() + 600000 });
                })
              }
            />
            <Button
              label="Remove"
              danger
              press={() =>
                ask("Remove reminder?", r.title, () =>
                  db("delete", { id: r.id }),
                )
              }
            />
          </View>
        )}
      </View>
    );
  }
  const mood: Mood =
    phase === "Listening"
      ? "listening"
      : ["Thinking", "Performing", "Observing"].includes(phase)
        ? "thinking"
        : phase === "Error"
          ? "error"
          : phase === "Idle"
            ? "idle"
            : "done";
  const idle = mood === "idle";
  const listening = !!live && live !== "connecting" && live !== "paused";
  const active = mood === "listening" || mood === "thinking";
  const upcoming = reminders.filter((r) => r.status === "scheduled");
  const languageButtons = choose(
    "language",
    { "en-IN": "English", "hi-IN": "हिन्दी", "bn-IN": "বাংলা" },
    "en-IN",
  );

  const said = turns.findLast((t) => t.role === "you")?.text;
  const lastReply = turns.findLast((t) => t.role !== "you");
  const answer = lastReply?.text;
  const listenText = words(
    "I’m listening…",
    "बोलिए, मैं सुन रहा हूँ…",
    "বলুন, শুনছি…",
  );
  const typeKey = {
    icon: "keypad-outline",
    label: words("Type", "लिखें", "লিখুন"),
    press: () => show(panel === "type" ? null : "type"),
  } as const;
  const home = (
    <Stage
      mood={mood}
      sessionActive={!!live}
      compact={!!live}
      conversation={
        expanded &&
        page === "Home" &&
        !welcome && (
          <Animated.View
            entering={p.reduce === "on" ? undefined : FadeInDown.duration(180)}
            style={{
              backgroundColor: "#080D0C",
              borderRadius: 24,
              marginHorizontal: -12,
              padding: 16,
              gap: 10,
              maxHeight: 300,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text
                style={{ fontWeight: "600", fontSize: 16, color: "#80E9B9" }}
              >
                {words("Conversation", "बातचीत", "কথোপকথন")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Collapse conversation"
                hitSlop={10}
                onPress={() => expand(false)}
              >
                <Ionicons name="chevron-up" color="white" size={22} />
              </Pressable>
            </View>
            <ScrollView
              accessibilityLiveRegion="polite"
              nestedScrollEnabled
              ref={conversation}
              onContentSizeChange={() =>
                conversation.current?.scrollToEnd({ animated: false })
              }
            >
              {turns.slice(-6).map((turn, i) => (
                <Text
                  key={i}
                  style={{
                    fontSize: 16,
                    lineHeight: 23,
                    marginBottom: 5,
                    color: turn.role === "you" ? "#AFEBD5" : "#F7FFF9",
                    textAlign: turn.role === "you" ? "right" : "left",
                  }}
                >
                  {turn.text}
                </Text>
              ))}
              {turns.length === 0 && idle && (
                <Text style={{ color: "#AFEBD5", fontSize: 16 }}>
                  {words(
                    "Tap the mic to start.",
                    "बोलने के लिए माइक दबाएँ।",
                    "মাইক চাপুন।",
                  )}
                </Text>
              )}
              {partial || mood === "listening" ? (
                <Text style={{ color: "#FFCD91", fontSize: 16 }}>
                  {partial || heard || listenText}
                </Text>
              ) : null}
            </ScrollView>
          </Animated.View>
        )
      }
      reduce={p.reduce === "on"}
      status={
        idle && live
          ? words(
              "Say “Open WhatsApp”",
              "कहें “व्हाट्सएप खोलो”",
              "বলুন “ইউটিউব খোলো”",
            )
          : idle
            ? words("Hello", "नमस्ते", "নমস্কার") + (p.name ? ", " + p.name : "")
            : mood === "listening"
              ? heard
                ? words("Listening", "सुन रहा हूँ", "শুনছি")
                : words(
                    "Say “Open WhatsApp”",
                    "कहें “व्हाट्सएप खोलो”",
                    "বলুন “ইউটিউব খোলো”",
                  )
              : mood === "thinking"
                ? speaking
                  ? words("Speaking…", "बोल रहा हूँ", "বলছি")
                  : words("Working on it…", "समझ रहा हूँ…", "বুঝছি…")
                : ""
      }
      title={
        idle && live
          ? listening
            ? listenText
            : words("One moment…", "एक पल…", "একটু…")
          : idle
            ? words(
                "What can I do for you?",
                "आज क्या करना है?",
                "আজ কী করতে হবে?",
              )
            : mood === "listening"
              ? heard || listenText
              : mood === "thinking"
                ? partial || heard || said || "…"
                : (answer ?? "")
      }
      said={mood === "done" || mood === "error" ? said : undefined}
      chips={
        idle && !panel && !live
          ? [
              ["logo-whatsapp", "WhatsApp", "Open WhatsApp"],
              ["logo-youtube", "YouTube", "Open YouTube"],
              ["map-outline", words("Maps", "मैप", "ম্যাপ"), "Open Maps"],
              ["car-outline", words("Ride", "गाड़ी", "গাড়ি"), "Uber kholo"],
              [
                "settings-outline",
                words("Settings", "सेटिंग्स", "সেটিংস"),
                "Open settings",
              ],
            ].map(([icon, label, command]) => ({
              icon: icon as Chip["icon"],
              label: label!,
              press: () => void submit(command!),
            }))
          : undefined
      }
      micLabel={
        live
          ? words("Stop listening", "सुनना बंद करें", "শোনা বন্ধ করুন")
          : mood === "listening"
            ? words(
                "Listening. Tap to finish",
                "सुन रहा हूँ। रोकने के लिए दबाएँ",
                "শুনছি। শেষ করতে চাপুন",
              )
            : mood === "thinking"
              ? words("Stop", "रोकें", "থামুন")
              : words("Tap to speak", "बोलने के लिए दबाएँ", "বলতে চাপুন")
      }
      mic={() => {
        show(null);
        if (live) talkNow();
        else if (mood === "thinking") stop();
        else if (mood === "listening") void mic();
        else talkNow();
      }}
      left={
        idle
          ? typeKey
          : {
              icon: "close",
              label: words("Close", "बंद करें", "বন্ধ"),
              press: () => {
                show(null);
                expand(false);
                stop(true);
              },
            }
      }
      right={
        idle
          ? {
              icon: "grid-outline",
              label: words("More", "और", "আরও"),
              press: () => show(panel === "actions" ? null : "actions"),
            }
          : active || !answer
            ? typeKey
            : {
                icon: "volume-high-outline",
                label: words("Listen again", "फिर सुनें", "আবার শুনুন"),
                press: () =>
                  attempt(() =>
                    playback(answer, undefined, lastReply?.shareable),
                  ),
              }
      }
    >
      {notice && <Label muted>{notice}</Label>}
      {(live || (idle && canShare && !panel)) && (
        <SessionControls
          live={live}
          mode={sharing}
          choose={selectSharing}
          start={() => startVoice(sharing)}
          end={() => attempt(() => native.endLive())}
        />
      )}
      {cloud && server.data?.mock && (
        <Label muted size={15}>
          Demo mode · Local commands work. AI answers are off.
        </Label>
      )}
      {mood === "error" && offer && (
        <View style={[st.sheet, { backgroundColor: c.paper }]}>
          <Label>
            {words(
              "I can use your phone’s own speech service instead. It may send your voice to its provider, such as Google. Don’t say passwords or codes.",
              "मैं फ़ोन की आवाज़ सेवा इस्तेमाल कर सकता हूँ। आपकी आवाज़ गूगल जैसी कंपनी को जा सकती है। पासवर्ड या कोड न बोलें।",
              "আমি ফোনের ভয়েস সেবা ব্যবহার করতে পারি। আপনার কথা গুগলের মতো সংস্থায় যেতে পারে। পাসওয়ার্ড বা কোড বলবেন না।",
            )}
          </Label>
          <Button
            primary
            label={words("Turn on voice", "आवाज़ चालू करें", "ভয়েস চালু করুন")}
            press={() => attempt(allowOnline)}
          />
        </View>
      )}
      {idle && !panel && !live && !notch && p.notch !== "later" && (
        <View style={[st.sheet, { backgroundColor: c.paper }]}>
          <Label bold>
            {words(
              "Talk to me in any app",
              "किसी भी ऐप में मुझसे बोलिए",
              "যেকোনো অ্যাপে আমার সঙ্গে কথা বলুন",
            )}
          </Label>
          <Label muted size={16}>
            {words(
              "Add a small button that stays on top of other apps. On the next screen, find Saathi and allow it.",
              "एक बटन जोड़ें जो दूसरे ऐप के ऊपर दिखेगा। अगली स्क्रीन पर साथी ढूँढकर चालू करें।",
              "অন্য অ্যাপের উপরে থাকবে এমন একটি বোতাম যোগ করুন। পরের স্ক্রিনে সাথী খুঁজে চালু করুন।",
            )}
          </Label>
          <View style={st.row}>
            <Button
              primary
              label={words("Turn on", "चालू करें", "চালু করুন")}
              press={() =>
                ask("Turn on the floating button?", overlayInfo, showNotch)
              }
            />
            <Button
              label={words("Not now", "अभी नहीं", "এখন নয়")}
              press={() => save("notch", "later")}
            />
          </View>
        </View>
      )}
      {apps && mood === "done" && (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {apps.map((app) => (
            <Pressable
              key={app.id}
              accessibilityRole="button"
              accessibilityLabel={"Open " + app.name}
              onPress={() => attempt(() => openListed(app))}
              style={({ pressed }) => ({
                width: "33.33%",
                alignItems: "center",
                gap: 6,
                paddingVertical: 12,
                paddingHorizontal: 4,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              {app.icon ? (
                <Image
                  source={{ uri: app.icon }}
                  style={{ width: 56, height: 56 }}
                />
              ) : (
                <Ionicons name="apps" size={56} color={c.green} />
              )}
              <Text
                numberOfLines={2}
                style={{ color: c.ink, fontSize: 16, textAlign: "center" }}
              >
                {app.name}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {pending?.step === "confirm" && mood === "done" && (
        <View style={st.row}>
          <Button
            primary
            label={words("Confirm", "हाँ", "হ্যাঁ")}
            press={() => void submit("yes")}
          />
          <Button
            danger
            label={words("Cancel", "नहीं", "না")}
            press={() => stop(true)}
          />
        </View>
      )}
      {pending?.step === "choice" &&
        pending.places?.map((v, i) => (
          <Button
            key={i}
            label={v.address}
            press={() => void submit("Choose destination", v)}
          />
        ))}
      {pending?.step === "contact" &&
        pending.candidates?.map((person, i, list) => (
          <Button
            key={i}
            label={i + 1 + ". " + contactLabel(person, list)}
            press={() => {
              if (useAssistant.getState().pending === pending)
                void submit("Choose contact", undefined, person);
            }}
          />
        ))}
      {pending?.step === "contact" && !readContacts && (
        <Button
          label={words(
            "Allow Contacts",
            "कॉन्टैक्ट की अनुमति दें",
            "কন্ট্যাক্টের অনুমতি দিন",
          )}
          press={() => attempt(allowContacts)}
        />
      )}
      {pending?.step === "contact" && (
        <Button
          primary
          label={words("Choose phone number", "नंबर चुनें", "নম্বর বাছুন")}
          press={() =>
            attempt(async () => {
              const person = await native.pick();
              if (person && useAssistant.getState().pending === pending)
                await submit("Choose contact", undefined, person);
            })
          }
        />
      )}
      {panel === "language" && languageButtons}
      {panel === "type" && (
        <>
          <Field
            autoFocus
            value={input}
            placeholder={words("Type a command", "यहाँ लिखें", "এখানে লিখুন")}
            onChangeText={write}
            maxLength={320}
            onSubmitEditing={send}
            returnKeyType="send"
          />
          {!!input.trim() && (
            <Button
              label={words("Continue", "आगे बढ़ें", "এগিয়ে যান")}
              primary
              press={send}
            />
          )}
        </>
      )}
      {panel === "actions" && (
        <>
          <View style={[st.row, { justifyContent: "center" }]}>
            <Button
              label={words("My apps", "मेरे ऐप", "আমার অ্যাপ")}
              press={() => {
                show(null);
                void submit("show my apps");
              }}
            />
            {sections.map((s) => (
              <Button key={s} label={s} press={() => navigate(s)} />
            ))}
          </View>
          {upcoming.slice(0, 2).map(reminder)}
        </>
      )}
    </Stage>
  );
  const family = page === "Family";
  const id = alias.toLowerCase().trim();
  const memory = (
    <>
      {family ? (
        <Label muted>
          Choose one number using Android Contacts. Only the selected name and
          phone number are saved on this phone. Reuse an alias to replace it.
        </Label>
      ) : (
        <>
          {toggle("Save new aliases and places", "memory", true)}
          {toggle("Keep conversation history", "history")}
          {choose(
            "days",
            { "1": "1 day", "7": "7 days", "30": "30 days" },
            "7",
          )}
          <Button
            danger
            label="Clear history"
            press={() =>
              ask(
                "Clear conversations?",
                "Reminders and contacts stay.",
                async () => {
                  stop(true);
                  await db("clear");
                },
              )
            }
          />
          <Label bold>Saved places</Label>
        </>
      )}
      {p.memory !== "off" && (
        <>
          <Field
            placeholder={family ? "Alias, e.g. Mummy" : "Label, e.g. Ghar"}
            value={alias}
            onChangeText={setAlias}
          />
          {!family && (
            <Field
              placeholder="Street, area and city"
              value={address}
              onChangeText={setAddress}
            />
          )}
          <Button
            primary
            label={family ? "Choose contact" : "Save address"}
            press={() =>
              attempt(async () => {
                if (!id || unsafe.test(id))
                  return Alert.alert("Choose a simple label");
                if (family) {
                  const person = await native.pick();
                  if (person)
                    ask(
                      "Save " + id + "?",
                      person.name + " · " + person.value,
                      () => db("contact", { id, ...person }),
                    );
                } else if (address.trim())
                  ask("Save " + id + "?", address, () =>
                    db("place", { id, value: address }),
                  );
              })
            }
          />
        </>
      )}
      {(family ? contacts : places).map((v) => (
        <View key={v.id} style={[st.sheet, { backgroundColor: c.paper }]}>
          <Label bold>{v.id}</Label>
          <Label>{v.value}</Label>
          <View style={st.row}>
            <Button
              label="Edit"
              press={() => {
                setAlias(v.id);
                setAddress(v.value);
              }}
            />
            <Button
              danger
              label="Remove"
              press={() =>
                remove(family ? "forgetContact" : "forgetPlace", v.id)
              }
            />
          </View>
        </View>
      ))}
      {!family && (
        <>
          <Label bold>Recent history</Label>
          {history.map((h, i) => (
            <Label key={i}>
              {h.role} · {h.text}
            </Label>
          ))}
        </>
      )}
    </>
  );
  const settings = (
    <>
      {setup}
      <Label bold>Appearance</Label>
      {choose(
        "theme",
        { auto: "System", light: "Light", dark: "Dark" },
        "auto",
      )}
      <Label bold>Floating button · {notch ? "On" : "Off"}</Label>
      <Label muted>
        A small button on top of other apps while your phone is unlocked. Tap it
        to talk without leaving the app, tap again to stop, or hold it to hide
        it. It cannot read your screen.
      </Label>
      <Button
        label={notch ? "Hide floating button" : "Show floating button"}
        press={() =>
          notch
            ? attempt(hideNotch)
            : native.canOverlay()
              ? attempt(showNotch)
              : ask("Turn on the floating button?", overlayInfo, showNotch)
        }
      />
      <Label bold>Contacts · {readContacts ? "On" : "Off"}</Label>
      <Label muted>
        Lets Saathi find a number when you say a name. Names are matched on this
        phone. Your contact list is never uploaded.
      </Label>
      {!readContacts && (
        <Button label="Allow Contacts" press={() => attempt(allowContacts)} />
      )}
      <Label bold>Let Saathi press Install · {connected ? "On" : "Off"}</Label>
      <Label muted>Optional. {disclosure}</Label>
      <Button
        label={connected ? "Manage or turn off" : "Turn on in Accessibility"}
        press={() =>
          ask("Open Android Accessibility?", disclosure, () =>
            native.launch("access", "", "", 0),
          )
        }
      />
      <Button
        label="Manage app permissions"
        press={() => attempt(() => native.launch("permissions", "", "", 0))}
      />
      {canUseCloud && (
        <>
          <Field
            placeholder="Private server access token"
            secureTextEntry
            autoCapitalize="none"
            value={token}
            onChangeText={setToken}
          />
          <Button
            label="Save access token"
            press={() =>
              attempt(async () => {
                await SecureStore.setItemAsync("token", token.trim());
                setToken("");
                await server.refetch();
              })
            }
          />
          <Label bold>Activity log</Label>
          <Label muted>
            For testing. While on, what you say, what Saathi says and does, and
            any errors are saved as text on your server for 7 days, so problems
            can be found. A sentence you say can include names or private
            details. Voice recordings, your contact list and your screen are
            never saved. Anyone with your access token can read it.
          </Label>
          {toggle("Share activity log", "logs")}
        </>
      )}
      <Button
        label="Delete all personal data"
        danger
        press={() =>
          ask(
            "Erase this phone’s data?",
            "This removes reminders, saved details, preferences, history and your server token. It also asks the server to delete your activity log.",
            async () => {
              stop(true);
              await clearLog();
              if (native.isLive()) await native.endLive();
              await native.setNotch(false, true);
              setNotch(false);
              await SecureStore.deleteItemAsync("token");
              await db("wipe");
              write("");
              navigate("Home");
            },
          )
        }
      />
      <Label muted>
        {name} · {Constants.expoConfig?.version}
      </Label>
    </>
  );
  if (outdated)
    return (
      <SafeAreaView style={{ flex: 1, padding: 24, backgroundColor: c.bg }}>
        <Label bold>Install the newest Saathi app to continue.</Label>
      </SafeAreaView>
    );
  return (
    <Theme.Provider value={c}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style={c === night ? "light" : "dark"} />
        <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 12,
              paddingVertical: 8,
              justifyContent: "space-between",
            }}
          >
            {ready && !welcome && page === "Home" ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Assistant settings"
                  onPress={() => {
                    if (!live) stop();
                    navigate("Settings");
                  }}
                  style={headerButton}
                >
                  <Ionicons name="options-outline" size={25} color={c.ink} />
                </Pressable>
                <VoiceNotch
                  mood={mood}
                  phase={phase}
                  expand={() => expand(!expanded)}
                  language={preferredLanguage()}
                  reduce={p.reduce === "on"}
                  speaking={speaking}
                  mic={() => {
                    show(null);
                    expand(true);
                    if (mood === "listening") void mic();
                    else talkNow();
                  }}
                  stop={() => {
                    if (live) attempt(() => native.endLive());
                    stop();
                    expand(false);
                  }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose language"
                  onPress={() => show(panel === "language" ? null : "language")}
                  style={headerButton}
                >
                  <Ionicons name="language-outline" size={25} color={c.ink} />
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Home"
                onPress={() => navigate("Home")}
                style={[st.row, { minHeight: 48 }]}
              >
                <Ionicons
                  name={welcome ? "leaf" : "arrow-back"}
                  size={24}
                  color={c.green}
                />
                <Label size={24} bold>
                  {name}
                </Label>
              </Pressable>
            )}
          </View>
          {ready && !welcome && page === "Home" ? (
            home
          ) : (
            <ScrollView
              key={page + welcome}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: 22,
                paddingVertical: 16,
                flexGrow: 1,
              }}
            >
              <Animated.View
                entering={
                  p.reduce === "on" ? undefined : FadeInDown.duration(360)
                }
                style={st.stack}
              >
                {!ready ? (
                  <Button
                    label="Load local data"
                    press={() =>
                      attempt(async () => {
                        await db();
                        loaded(true);
                      })
                    }
                  />
                ) : welcome ? (
                  <>
                    <View
                      style={{ alignItems: "center", gap: 12, paddingTop: 12 }}
                    >
                      <Display size={38} center>
                        {words("Hello, I’m ", "नमस्ते, मैं हूँ ", "নমস্কার, আমি ") +
                          name}
                      </Display>
                      <Label muted>
                        {words(
                          "Tell me what you need. I’ll do it.",
                          "बस बोलिए, काम मैं कर दूँगा।",
                          "শুধু বলুন, কাজ আমি করব।",
                        )}
                      </Label>
                      <Mascot size={230} reduce={p.reduce === "on"} />
                      {languageButtons}
                      <Button
                        label={words(
                          "Tap to speak",
                          "बोलने के लिए दबाएँ",
                          "বলতে চাপুন",
                        )}
                        primary
                        press={() =>
                          attempt(async () => {
                            await pref("setup", "yes");
                            await mic();
                          })
                        }
                      />
                      <Button
                        label={words("Look around first", "पहले देखें", "আগে দেখি")}
                        press={() => save("setup", "yes")}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    {page !== "Home" && (
                      <Label size={32} bold>
                        {page}
                      </Label>
                    )}
                    {page === "Settings" ? (
                      settings
                    ) : page === "Reminders" ? (
                      <>
                        <Label muted>
                          Say or type “Kal subah 8 baje dawa ka reminder laga
                          do”. Use “daily 8 am medicine reminder” for daily
                          alerts. Delivery is approximate.
                        </Label>
                        {reminders.map(reminder)}
                      </>
                    ) : (
                      memory
                    )}
                  </>
                )}
              </Animated.View>
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Theme.Provider>
  );
}
