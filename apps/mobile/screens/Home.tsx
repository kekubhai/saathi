import React, { useEffect, useState } from "react";
import {
  Alert,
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
  Wave,
  day,
  night,
} from "../components/Controls";
import {
  canUseCloud,
  config,
  db,
  native,
  pref,
  useMemory,
} from "../services/native";
import {
  preferredLanguage,
  mic,
  notifyPermission,
  playback,
  stop,
  submit,
  useAssistant,
  words,
} from "../services/assistant";
import { unsafe } from "../services/policy";

const name = Constants.expoConfig?.name ?? "Saathi";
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
  const { phase, pending, turns, notice } = useAssistant();
  const [page, go] = useState<Page>("Home");
  const [ready, loaded] = useState(false);
  const [input, write] = useState("");
  const [alias, setAlias] = useState("");
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  const [bubble, setBubble] = useState(false);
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
  const server = useQuery({
    queryKey: ["config"],
    queryFn: config,
    enabled: cloud,
  });
  const welcome = !p.setup;
  function save(key: string, value: string) {
    if (key === "language" || key === "cloud") stop();
    attempt(() => pref(key, value));
  }
  function navigate(to: Page) {
    go(to);
    setAlias("");
    setAddress("");
    setToken("");
  }
  useEffect(() => {
    function refresh() {
      setConnected(native.connected());
      setBubble(native.enabled());
      attempt(async () => {
        await db();
        loaded(true);
        if (native.takeTap() && useMemory.getState().prefs.setup) {
          go("Home");
          if (AppState.currentState === "active") void mic();
        }
      });
    }
    refresh();
    const a = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    const b = native.addListener("command", (e) => {
      if (e.action === "stop") stop();
      else if (AppState.currentState === "active") refresh();
    });
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  useEffect(() => {
    const b = BackHandler.addEventListener("hardwareBackPress", () => {
      if (page === "Home") return false;
      navigate("Home");
      return true;
    });
    return () => b.remove();
  }, [page]);
  function send() {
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
          <Label bold>Voice</Label>
          {choose(
            "voice",
            { shubh: "Shubh", ritu: "Ritu", device: "Device only" },
            "shubh",
          )}
          <Label muted>
            Microphone audio goes to the configured server and speech provider.
            Unmatched commands may go to an AI provider. Cloud voices use short
            status messages. Never say or type secrets. Device voices need an
            installed language.
          </Label>
          {toggle("Cloud commands", "cloud")}
        </>
      ) : (
        <Label muted>
          This build works on your phone without a server. Tap a shortcut or
          type a command. Voice input needs Android 12 or later and an offline
          language pack.
        </Label>
      )}
      {cloud && (
        <Label bold>
          {server.data?.mock
            ? "MOCK · Voice always gives “Open YouTube”"
            : server.data
              ? "Live providers configured"
              : "Checking API · Voice may be unavailable"}
        </Label>
      )}
      {toggle("Reduce animation", "reduce")}
      {welcome && (
        <>
          <Label muted>
            A family member can help choose these settings. You can change them
            anytime.
          </Label>
          <Button
            label="Start · शुरू करें · শুরু করুন"
            primary
            press={() => save("setup", "yes")}
          />
        </>
      )}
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
  const listening = phase === "Listening";
  const upcoming = reminders.filter((r) => r.status === "scheduled");
  const talk = words("Tap to speak", "बोलने के लिए दबाएँ", "বলতে চাপুন");
  const home = (
    <>
      <Label size={32} bold>
        {words("Hello", "नमस्ते", "নমস্কার")}
        {p.name ? ", " + p.name : ""}
      </Label>
      <Label muted size={20}>
        {words(
          "How can I help today?",
          "आज मैं क्या मदद करूँ?",
          "আজ কী সাহায্য করতে পারি?",
        )}
      </Label>
      <View style={{ alignItems: "center", gap: 5, paddingVertical: 8 }}>
        <View
          style={{ padding: 14, backgroundColor: c.mint, borderRadius: 110 }}
        >
          <Pressable
            accessibilityLabel={listening ? "Finish speaking" : talk}
            accessibilityRole="button"
            onPress={() => void mic()}
            style={({ pressed }) => ({
              width: 138,
              height: 138,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: listening ? "#AD5011" : "#176B52",
              borderRadius: 70,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons
              name={listening ? "square" : "mic"}
              size={64}
              color="white"
            />
          </Pressable>
        </View>
        <Wave active={listening && p.reduce !== "on"} />
        <Text
          accessibilityLiveRegion="polite"
          style={{ fontSize: 21, fontWeight: "600", color: c.green }}
        >
          {listening
            ? "Listening · Tap to finish"
            : ["Thinking", "Transcribing", "Performing", "Confirm"].includes(
                  phase,
                )
              ? phase
              : talk}
        </Text>
        <Label muted size={15}>
          {!cloud
            ? "On device · Offline voice on supported phones"
            : server.data?.mock
              ? "MOCK · Fixed voice example: Open YouTube"
              : server.data
                ? "Cloud voice enabled"
                : "API status unknown"}
        </Label>
      </View>
      {notice && <Label bold>{notice}</Label>}
      {turns.length > 0 && (
        <View style={[st.sheet, { backgroundColor: c.paper }]}>
          {turns.slice(-2).map((t, i) => (
            <View key={i} style={st.stack}>
              <Label muted size={15}>
                {t.role === "you" ? "You" : name}
              </Label>
              <Label size={20}>{t.text}</Label>
              {t.role !== "you" && (
                <Button
                  label="Listen again"
                  press={() => attempt(() => playback(t.text))}
                />
              )}
            </View>
          ))}
        </View>
      )}
      {pending?.step === "confirm" && (
        <View style={st.row}>
          <Button
            primary
            label={words("Confirm", "हाँ", "হ্যাঁ")}
            press={() => void submit("yes")}
          />
          <Button danger label="Cancel" press={() => stop()} />
        </View>
      )}
      {pending?.step === "choice" &&
        pending.places?.map((v, i) => (
          <Button
            key={i}
            label={v.address}
            press={() => void submit("Choose destination", false, v)}
          />
        ))}
      {pending?.step === "contact" && (
        <Button
          label="Choose phone number"
          press={() =>
            attempt(async () => {
              const person = await native.pick();
              if (person && useAssistant.getState().pending === pending)
                await submit("Choose contact", false, undefined, person);
            })
          }
        />
      )}
      <Field
        value={input}
        placeholder={words("Type a command", "यहाँ लिखें", "এখানে লিখুন")}
        onChangeText={write}
        maxLength={320}
        onSubmitEditing={send}
        returnKeyType="send"
      />
      {input.trim() !== "" && <Button label="Continue" primary press={send} />}
      <Label bold>{words("Tap or say", "दबाएँ या बोलें", "চাপুন বা বলুন")}</Label>
      <View style={st.row}>
        {[
          "Open settings",
          "Open YouTube",
          "Open Maps",
          "Open WhatsApp",
          "Uber kholo",
          "Reminders",
          "Remind me in 5 minutes to drink water",
        ].map((x) => (
          <Button label={x} key={x} press={() => void submit(x)} />
        ))}
      </View>
      {upcoming.length > 0 && <Label bold>Coming up</Label>}
      {upcoming.slice(0, 2).map(reminder)}
      <Label bold>Manage</Label>
      <View style={st.row}>
        {sections.map((s) => (
          <Button key={s} label={s} press={() => navigate(s)} />
        ))}
      </View>
      {turns.length > 2 && (
        <>
          <Label bold>Earlier in this conversation</Label>
          {turns.slice(0, -2).map((t, i) => (
            <Label key={i}>
              {t.role} · {t.text}
            </Label>
          ))}
        </>
      )}
    </>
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
      <Label bold>
        Optional accessibility · {connected ? "Connected" : "Off"}
      </Label>
      <Label muted>
        The service can inspect accessible text and controls, identify the
        current app and show a floating button. It reads supported screens aloud
        locally and can scroll or go back when asked. No screen content is saved
        or shared. Disable the service in Android Accessibility at any time.
      </Label>
      <Button
        label={connected ? "Manage or disable service" : "Accessibility setup"}
        press={() =>
          ask(
            "Open Android Accessibility?",
            "Allow access only if you want the floating button, screen reading or navigation described above.",
            () => native.launch("access", "", "", 0),
          )
        }
      />
      {connected && (
        <Button
          label={bubble ? "Hide floating button" : "Show floating button"}
          press={() =>
            attempt(async () => {
              await native.bubble(!bubble, preferredLanguage());
              setBubble(!bubble);
            })
          }
        />
      )}
      <Label muted>
        Hold the button for Read aloud, Stop and Close. Microphone access is
        used only for speech. Notifications deliver reminders. No location
        permission is required.
      </Label>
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
              await native.bubble(false, preferredLanguage());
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
            style={[
              st.row,
              {
                paddingHorizontal: 20,
                paddingVertical: 8,
                justifyContent: "space-between",
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Home"
              onPress={() => navigate("Home")}
              style={[st.row, { minHeight: 52 }]}
            >
              <View
                style={{
                  backgroundColor: "#176B52",
                  padding: 9,
                  borderRadius: 20,
                }}
              >
                <Ionicons
                  name={page === "Home" ? "leaf" : "arrow-back"}
                  size={24}
                  color="white"
                />
              </View>
              <Label size={24} bold>
                {name}
              </Label>
            </Pressable>
            {!welcome && (
              <View style={st.row}>
                <Button label="Stop" danger press={() => stop()} />
                <Pressable
                  accessibilityLabel="Settings"
                  accessibilityRole="button"
                  onPress={() => navigate("Settings")}
                  style={{ padding: 12 }}
                >
                  <Ionicons name="settings-outline" size={26} color={c.green} />
                </Pressable>
              </View>
            )}
          </View>
          <ScrollView
            key={page + welcome}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 22, paddingBottom: 62 }}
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
                  <Label size={35} bold>
                    Welcome · नमस्ते
                  </Label>
                  <Label size={22}>আপনাকে স্বাগত</Label>
                  {setup}
                </>
              ) : (
                <>
                  {page !== "Home" && (
                    <Label size={32} bold>
                      {page}
                    </Label>
                  )}
                  {page === "Home" ? (
                    home
                  ) : page === "Settings" ? (
                    settings
                  ) : page === "Reminders" ? (
                    <>
                      <Label muted>
                        Say or type “Kal subah 8 baje dawa ka reminder laga do”.
                        Use “daily 8 am medicine reminder” for daily alerts.
                        Delivery is approximate.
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
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Theme.Provider>
  );
}
