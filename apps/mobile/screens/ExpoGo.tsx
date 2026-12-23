import React, { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  TextInput,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Launcher from "expo-intent-launcher";
import { Button, Label, Theme, day, night } from "../components/Controls";
import { VoiceNotch } from "../components/VoiceNotch";
import { Stage, type Mood } from "../components/Stage";
import { appName, local, unsafe, type Plan } from "../services/policy";
import { quiet, useVoice } from "../services/voice";

// Expo Go has no speech recognition. The keyboard's own microphone supplies the
// words, and a pause runs the command, so nothing needs to be pressed after speaking.
const known: Record<string, { ids: string[]; link?: string; web: string }> = {
  whatsapp: {
    ids: ["com.whatsapp", "com.whatsapp.w4b"],
    link: "whatsapp://send",
    web: "https://wa.me/",
  },
  youtube: {
    ids: ["com.google.android.youtube"],
    link: "vnd.youtube://",
    web: "https://www.youtube.com/",
  },
  maps: {
    ids: ["com.google.android.apps.maps"],
    link: "geo:0,0",
    web: "https://www.google.com/maps/",
  },
  uber: { ids: ["com.ubercab"], link: "uber://", web: "https://m.uber.com/" },
  spotify: {
    ids: ["com.spotify.music"],
    link: "spotify://",
    web: "https://open.spotify.com/",
  },
  amazon: {
    ids: ["in.amazon.mShop.android.shopping"],
    web: "https://www.amazon.in/",
  },
  flipkart: {
    ids: ["com.flipkart.android"],
    link: "flipkart://",
    web: "https://www.flipkart.com/",
  },
  blinkit: { ids: ["com.grofers.customerapp"], web: "https://blinkit.com/" },
  swiggy: {
    ids: ["in.swiggy.android"],
    link: "swiggy://",
    web: "https://www.swiggy.com/",
  },
  zomato: {
    ids: ["com.application.zomato"],
    link: "zomato://",
    web: "https://www.zomato.com/",
  },
  playstore: {
    ids: ["com.android.vending"],
    web: "https://play.google.com/store/apps",
  },
};
const names: Record<string, string> = {
  whatsapp: "WhatsApp",
  youtube: "YouTube",
  maps: "Google Maps",
  playstore: "Play Store",
};
const pretty = (s: string) =>
  names[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

async function openApp(name: string) {
  const app = known[name];
  if (!app) return "";
  for (const id of app.ids)
    try {
      await Launcher.openApplication(id);
      return "Opening " + pretty(name) + ".";
    } catch {
      // Not installed, or hidden from Expo Go. Try the next way in.
    }
  if (app.link)
    try {
      await Linking.openURL(app.link);
      return "Opening " + pretty(name) + ".";
    } catch {
      // Fall through to the website.
    }
  await Linking.openURL(app.web);
  return "Opening " + pretty(name) + " in your browser.";
}
async function perform(p: Plan) {
  const q = encodeURIComponent(p.target);
  if (p.tool === "open_settings") {
    await Linking.sendIntent("android.settings.SETTINGS");
    return "Opening Settings.";
  }
  if (p.tool === "search_youtube") {
    await Linking.openURL("https://www.youtube.com/results?search_query=" + q);
    return "Searching YouTube for " + p.target + ".";
  }
  if (p.tool === "install_app") {
    const search = "search?q=" + q + "&c=apps";
    try {
      await Linking.openURL("market://" + search);
    } catch {
      await Linking.openURL("https://play.google.com/store/" + search);
    }
    return (
      "Opening Play Store for " +
      p.target +
      ". Check the name, then tap Install."
    );
  }
  if (p.tool === "list_apps")
    return "Listing your apps needs the full Saathi app.";
  if (p.tool === "search_web") {
    await Linking.openURL("https://www.google.com/search?q=" + q);
    return "Searching the web for " + p.target + ".";
  }
  if (p.tool === "search_location") {
    await Linking.openURL(
      "https://www.google.com/maps/search/?api=1&query=" + q,
    );
    return "Finding " + p.target + " on the map.";
  }
  if (p.tool === "draft_whatsapp_message" && p.detail) {
    await Linking.openURL(
      "whatsapp://send?text=" + encodeURIComponent(p.detail),
    );
    return "Message ready. Choose " + p.target + " in WhatsApp, then send.";
  }
  if (p.tool === "prepare_uber_ride") return openApp("uber");
  if (p.tool === "open_app") return openApp(appName(p.target));
  const shop = p.tool.replace("search_", "");
  if (known[shop])
    return (await openApp(shop)) + " Search for " + p.target + " there.";
  return "";
}

export default function ExpoGo() {
  const colors = useColorScheme() === "dark" ? night : day;
  const [mood, feel] = useState<Mood>("idle");
  const [text, write] = useState("");
  const [answer, reply] = useState("");
  const input = useRef<TextInput>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(settle.current);
    },
    [],
  );
  function reset() {
    clearTimeout(timer.current);
    quiet();
    write("");
    reply("");
    feel("idle");
  }
  function listen() {
    reset();
    feel("listening");
  }
  function heard(value: string) {
    write(value);
    // Movement here follows arriving words. Expo Go gives no microphone level.
    useVoice.setState({ level: 0.75 });
    clearTimeout(settle.current);
    settle.current = setTimeout(() => quiet(), 350);
    clearTimeout(timer.current);
    if (local(value, "en-IN"))
      timer.current = setTimeout(() => void run(value), 1500);
  }
  async function run(command: string) {
    clearTimeout(timer.current);
    if (!command.trim()) return;
    input.current?.blur();
    quiet();
    write(command);
    feel("thinking");
    const plan = local(command, "en-IN");
    if (plan?.tool === "cancel_task") return reset();
    try {
      const result = unsafe.test(command)
        ? "I can’t handle PINs, passwords or payments."
        : plan
          ? await perform(plan)
          : "";
      reply(
        result ||
          "That needs the full Saathi app. In Expo Go, try “Open WhatsApp” or “Play old Hindi songs”.",
      );
      feel(result ? "done" : "error");
    } catch {
      reply("Android could not open that. Check that the app is installed.");
      feel("error");
    }
  }
  function onMic() {
    if (mood !== "listening") listen();
    else if (text) void run(text);
    else reset();
  }
  const idle = mood === "idle";
  return (
    <Theme.Provider value={colors}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
          <VoiceNotch mood={mood} mic={onMic} stop={reset} />
          <Stage
            mood={mood}
            status={
              idle
                ? "Saathi · Expo Go preview"
                : mood === "listening"
                  ? text
                    ? "I’ll start when you pause"
                    : "Tap the mic on your keyboard, then speak"
                  : mood === "thinking"
                    ? "Working on it…"
                    : ""
            }
            title={
              idle
                ? "What can I do for you?"
                : mood === "listening"
                  ? text || "I’m listening…"
                  : mood === "thinking"
                    ? text
                    : answer
            }
            said={mood === "done" || mood === "error" ? text : undefined}
            chips={
              idle
                ? [
                    {
                      icon: "logo-whatsapp",
                      label: "WhatsApp",
                      press: () => void run("Open WhatsApp"),
                    },
                    {
                      icon: "logo-youtube",
                      label: "YouTube",
                      press: () => void run("Open YouTube"),
                    },
                    {
                      icon: "map-outline",
                      label: "Maps",
                      press: () => void run("Open Maps"),
                    },
                    {
                      icon: "car-outline",
                      label: "Ride",
                      press: () => void run("Open Uber"),
                    },
                    {
                      icon: "settings-outline",
                      label: "Settings",
                      press: () => void run("Open settings"),
                    },
                  ]
                : undefined
            }
            micLabel={mood === "listening" ? "Finish" : "Tap to speak"}
            mic={onMic}
            left={{ icon: "close", label: "Close", press: reset }}
            right={{ icon: "keypad-outline", label: "Type", press: listen }}
          >
            {mood === "listening" ? (
              <>
                <TextInput
                  ref={input}
                  autoFocus
                  accessibilityLabel="Your command"
                  value={text}
                  onChangeText={heard}
                  maxLength={200}
                  returnKeyType="go"
                  onSubmitEditing={() => void run(text)}
                  style={{
                    minHeight: 52,
                    fontSize: 18,
                    color: colors.ink,
                    backgroundColor: colors.paper,
                    borderRadius: 26,
                    paddingHorizontal: 20,
                  }}
                />
                {text ? (
                  <Button primary label="Go" press={() => void run(text)} />
                ) : null}
              </>
            ) : null}
            {mood === "error" ? (
              <Label muted size={16}>
                The Saathi APK listens directly and can open any app you have.
              </Label>
            ) : null}
          </Stage>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Theme.Provider>
  );
}
