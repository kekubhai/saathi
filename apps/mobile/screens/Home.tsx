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
import { Stage, Mascot, Display, type Mood } from "../components/Stage";
import {
  SessionControls,
  type Mode,
  type LiveState,
} from "../components/SessionControls";
import { VoiceNotch } from "../components/VoiceNotch";
import { useVoice } from "../services/voice";
import {
  serverAddress,
  normalizeServer,
  config,
  db,
  native,
  pref,
  useMemory,
} from "../services/native";
import {
  preferredLanguage,
  allowOnline,
  mic,
  interruptTurn,
  notifyPermission,
  playback,
  stop,
  submit,
  useAssistant,
  words,
} from "../services/assistant";
import { contactLabel } from "../services/contacts";
import { unsafe } from "../services/policy";

const name = Constants.expoConfig?.name ?? "Saathi";
const headerButton = {
  width: 48,
  height: 48,
  justifyContent: "center",
  alignItems: "center",
} as const;
const sections = ["Family", "Reminders", "Memory", "Settings"] as const;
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
  const { phase, pending, turns, notice, offer, speaking, partial } =
    useAssistant();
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
  const [readContacts, setReadContacts] = useState(false);
  const [live, setLive] = useState<LiveState>("off");
  const [sharingMode, selectMode] = useState<Mode>("voice");
  const startFromNotch = React.useRef<() => void>(() => void mic());
  const [bubble, setBubble] = useState(false);
  const [overlayAllowed, setOverlayAllowed] = useState(false);
  const mode = useColorScheme();
  const c =
    (p.theme ?? "auto") === "auto"
      ? mode === "dark"
        ? night
        : day
      : p.theme === "dark"
        ? night
        : day;
  const [serverInput, setServerInput] = useState("");
  const endpoint = serverAddress(p);
  const canUseCloud = !!endpoint;
  const cloud = canUseCloud && p.cloud === "on";
  const server = useQuery({
    queryKey: ["config", endpoint],
    queryFn: config,
    enabled: cloud,
  });
  const welcome = !p.setup;
  function save(key: string, value: string) {
    if (key === "language" || key === "cloud" || key === "online") {
      if (native.isLive()) void native.endLive();
      stop(true);
    }
    if (bubble && key === "reduce")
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
    setServerInput("");
  }
  useEffect(() => {
    function refresh() {
      setReadContacts(native.canReadContacts());
      setOverlayAllowed(native.canOverlay());
      setBubble(native.notchRunning());
      attempt(async () => {
        await db();
        loaded(true);
        if (
          AppState.currentState === "active" &&
          useMemory.getState().prefs.setup &&
          native.takeTap()
        ) {
          navigate("Home");
          startFromNotch.current();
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
    const liveEvents = native.addListener("live", ({ action, text }) => {
      if (action === "interrupt") interruptTurn();
      if (action === "transcript" && native.liveListening())
        void submit(text, undefined, undefined, true);
      if (action === "connecting") setLive("connecting");
      if (action === "live")
        setLive(text === "Screen" ? "screen" : text === "App" ? "app" : "live");
      if (action === "ended") {
        stop(true);
        setLive("off");
      }
      if (action === "speechError")
        Alert.alert(
          "Voice stopped",
          text ||
            "Check the microphone, server token and connection, then start again.",
        );
    });
    const b = native.addListener("command", (e) => {
      if (e.action === "stop") stop();
      else if (AppState.currentState === "active") refresh();
    });
    return () => {
      liveEvents.remove();
      a.remove();
      focus.remove();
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
  async function changeServer(url: string) {
    if (native.isLive()) await native.endLive();
    stop(true);
    await pref("cloud", "off");
    await SecureStore.deleteItemAsync("token");
    await pref("server", url);
    setToken("");
    setServerInput("");
  }
  function enableContacts() {
    attempt(async () => {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_CONTACTS,
      );
      setReadContacts(result === "granted");
      if (result === "never_ask_again")
        Alert.alert(
          "Contacts are off",
          "Use Manage app permissions in Settings to allow Contacts.",
        );
    });
  }

  function startSharing(mode: Mode) {
    if (native.isLive()) return;
    const disclosure =
      mode === "screen"
        ? "Each request can send a screenshot from ANY visible app to OpenAI via your server, including notifications and private messages. Avoid passwords, banking and private screens. Choose Entire screen in Android only if you agree."
        : mode === "app"
          ? "Choose a single app in Android. Return to Saathi once, then reopen that app to include its image with each request to OpenAI. Images pause outside that app."
          : "No screen images are sent.";
    ask(
      mode === "screen"
        ? "Share your entire screen with OpenAI?"
        : mode === "app"
          ? "Share one app with voice?"
          : "Start continuous voice?",
      disclosure +
        " Your microphone streams to OpenAI via your server across app switches for up to 10 minutes. Say “stop listening” or tap Stop session in the notification.",
      async () => {
        const access = await SecureStore.getItemAsync("token");
        if (!normalizeServer(endpoint) || !access || access.length < 32)
          return Alert.alert(
            "Connect your HTTPS server and save its private access token first.",
          );
        if (Number(Platform.Version) < (mode === "voice" ? 30 : 34))
          return Alert.alert(
            mode === "voice"
              ? "Live voice needs Android 11 or later."
              : "Screen sharing needs Android 14 or later.",
          );
        if (
          !(await notifyPermission()) ||
          (await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          )) !== "granted"
        )
          return Alert.alert(
            "Allow notifications and microphone access to start.",
          );
        stop(true);
        navigate("Home");
        selectMode(mode);
        setLive("connecting");
        try {
          await native.startLive(endpoint, access, mode);
        } catch (e) {
          setLive("off");
          throw e;
        }
      },
    );
  }
  const contactControl = readContacts ? (
    <Label muted>
      Contact matching is on · Names are matched on this phone.
    </Label>
  ) : (
    <View style={st.stack}>
      <Button label="Enable contact matching" press={enableContacts} />
      <Label muted>
        Optional. Find people by name on this phone for messages and calls.
        Saved aliases also work without access.
      </Label>
    </View>
  );
  const liveReady =
    cloud &&
    !!server.data?.vision &&
    !server.isError &&
    Number(Platform.Version) >= 30;
  function startConversation() {
    if (live !== "off") return;
    if (liveReady && !pending) startSharing(sharingMode);
    else void mic();
  }
  startFromNotch.current = () => {
    if (
      useMemory.getState().prefs.cloud === "on" &&
      Number(Platform.Version) >= 30 &&
      !useAssistant.getState().pending
    )
      startSharing("voice");
    else void mic();
  };
  const liveControls =
    live !== "off" || (liveReady && !pending && page === "Home") ? (
      <SessionControls
        live={live}
        mode={sharingMode}
        choose={selectMode}
        start={() => startSharing(sharingMode)}
        end={() => attempt(() => native.endLive())}
        contacts={readContacts}
        allowContacts={enableContacts}
        overlay={overlayAllowed}
        settings={() => navigate("Settings")}
      />
    ) : null;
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
      <>
        <Label bold>Saathi server</Label>
        <Label muted>
          {endpoint ? "Server · " + endpoint : "No server configured."} For AI,
          enter your trusted Saathi HTTPS address. Changing servers clears the
          saved token and turns off AI.
        </Label>
        <Field
          placeholder="https://your-saathi-server.example"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          value={serverInput}
          onChangeText={setServerInput}
        />
        <View style={st.row}>
          <Button
            label="Save server"
            press={() => {
              const url = normalizeServer(serverInput);
              if (!url)
                return Alert.alert(
                  "Enter a valid HTTPS server address",
                  "Use only the server origin, without a path, password or query.",
                );
              if (url !== endpoint) attempt(() => changeServer(url));
            }}
          />
          {!!p.server && (
            <Button
              label="Forget server"
              press={() => attempt(() => changeServer(""))}
            />
          )}
        </View>
      </>
      {canUseCloud ? (
        <>
          <Label bold>AI assistant</Label>
          <Label muted>
            For one-off commands Android turns speech into text. With AI on,
            voice transcripts and typed requests go to your server and AI
            provider as text with up to two recent AI exchanges. Close clears
            this context. Routine requests open apps and drafts directly. Never
            share private codes. Live sharing separately streams microphone
            audio and sends app images with requests.
          </Label>
          {toggle("AI answers and commands", "cloud")}
        </>
      ) : (
        <Label muted>
          Connect a server to use voice and typed requests. Your saved reminders
          and settings remain available offline.
        </Label>
      )}
      {cloud && (
        <Label bold>
          {server.data
            ? "AI provider · " + (server.data.reasoning ?? "configured")
            : server.isError
              ? "AI unavailable · Check server and token"
              : "Checking AI connection…"}
        </Label>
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
  const active = mood === "listening" || mood === "thinking";
  const upcoming = reminders.filter((r) => r.status === "scheduled");
  const languageButtons = choose(
    "language",
    { "en-IN": "English", "hi-IN": "हिन्दी", "bn-IN": "বাংলা" },
    "en-IN",
  );

  const said = turns.findLast((t) => t.role === "you")?.text;
  const answer = turns.findLast((t) => t.role !== "you")?.text;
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
      sessionActive={live !== "off"}
      compact={liveReady || live !== "off"}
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
        live !== "off" && idle
          ? live === "connecting"
            ? "Getting ready…"
            : "Live conversation"
          : idle
            ? words("Hello", "नमस्ते", "নমস্কার") + (p.name ? ", " + p.name : "")
            : mood === "listening"
              ? words("Listening", "सुन रहा हूँ", "শুনছি")
              : mood === "thinking"
                ? speaking
                  ? words("Speaking…", "बोल रहा हूँ", "বলছি")
                  : words("Working on it…", "समझ रहा हूँ…", "বুঝছি…")
                : ""
      }
      title={
        live !== "off" && idle
          ? live === "connecting"
            ? "Connecting…"
            : listenText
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
      micLabel={
        live !== "off"
          ? "Stop session"
          : mood === "listening"
            ? words(
                "Listening. Tap to finish",
                "सुन रहा हूँ। रोकने के लिए दबाएँ",
                "শুনছি। শেষ করতে চাপুন",
              )
            : mood === "thinking"
              ? words("Stop", "रोकें", "থামুন")
              : liveReady && !pending
                ? "Start live session"
                : words("Tap to speak", "बोलने के लिए दबाएँ", "বলতে চাপুন")
      }
      mic={() => {
        show(null);
        if (live !== "off") void native.endLive();
        else if (mood === "thinking") stop();
        else startConversation();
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
                press: () => attempt(() => playback(answer)),
              }
      }
    >
      {notice && <Label muted>{notice}</Label>}
      {!pending && liveControls}
      {idle && liveReady && live === "off" && (
        <Button label="Single voice command" press={() => void mic()} />
      )}
      {idle && !cloud && (
        <Button
          label="Connect AI in settings"
          press={() => navigate("Settings")}
        />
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
      {pending?.step === "contact" && !readContacts && contactControl}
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
      {!!pending && liveControls}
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
      {liveControls}
      {setup}
      <Label bold>Contacts</Label>
      {contactControl}
      <Label bold>Appearance</Label>
      {choose(
        "theme",
        { auto: "System", light: "Light", dark: "Dark" },
        "auto",
      )}
      <>
        <Label bold>Floating voice notch</Label>
        <Label muted>
          The optional shortcut appears above other apps while your phone is
          unlocked. Tap it to open Saathi for live voice. It cannot read the
          screen or control other apps. During live sharing tap it to end the
          session. Hold to hide it.
        </Label>
        {!overlayAllowed && (
          <Button
            label="Allow display over other apps"
            press={() =>
              ask(
                "Show Saathi over other apps?",
                "Select Saathi and allow display over other apps. Then return here and tap Show voice notch. Turn this permission off in Android settings at any time.",
                () => native.launch("overlay_settings", "", "", 0),
              )
            }
          />
        )}
        {(overlayAllowed || bubble) && (
          <Button
            label={bubble ? "Hide voice notch" : "Show voice notch"}
            press={() =>
              attempt(async () => {
                if (!bubble && !(await notifyPermission())) {
                  Alert.alert(
                    "Notifications are off",
                    "Allow notifications to keep the notch stop control available.",
                  );
                  return;
                }
                await native.setNotch(!bubble, p.reduce === "on");
                setBubble(!bubble);
              })
            }
          />
        )}
      </>
      <Button
        label="Manage app permissions"
        press={() => attempt(() => native.launch("permissions", "", "", 0))}
      />
      {canUseCloud && (
        <>
          <Label muted>
            Use the private token from your Saathi server. Keep your OpenAI key
            on the server.
          </Label>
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
                if (/^sk-/i.test(token.trim())) {
                  Alert.alert(
                    "Use a Saathi server token",
                    "Do not enter an OpenAI key here.",
                  );
                  return;
                }
                if (native.isLive()) await native.endLive();
                await SecureStore.setItemAsync("token", token.trim());
                setToken("");
                if (cloud) await server.refetch();
                else
                  Alert.alert(
                    "Token saved",
                    "Turn on AI answers and commands to connect.",
                  );
              })
            }
          />
        </>
      )}
      <Button
        label="Delete all personal data"
        danger
        press={() =>
          ask(
            "Erase this phone’s data?",
            "This removes reminders, saved details, preferences, history and your server token.",
            async () => {
              stop(true);
              if (native.isLive()) await native.endLive();
              await native.setNotch(false, true);
              setBubble(false);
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
                    if (live === "off") stop();
                    navigate("Settings");
                  }}
                  style={headerButton}
                >
                  <Ionicons name="options-outline" size={25} color={c.ink} />
                </Pressable>
                <VoiceNotch
                  mood={mood}
                  phase={live !== "off" && !active ? "Listening" : phase}
                  expand={() => expand(!expanded)}
                  language={preferredLanguage()}
                  reduce={p.reduce === "on"}
                  speaking={speaking}
                  mic={() => {
                    show(null);
                    if (live !== "off") void native.endLive();
                    else startConversation();
                  }}
                  stop={() => {
                    if (live !== "off") void native.endLive();
                    else stop();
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
