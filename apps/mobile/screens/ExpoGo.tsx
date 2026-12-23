import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, TextInput, useColorScheme } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Label, Theme, day, night } from "../components/Controls";
import { VoiceNotch } from "../components/VoiceNotch";
import { Stage, type Mood } from "../components/Stage";
import { previewRequest } from "../services/preview";
import { quiet } from "../services/voice";
export default function ExpoGo() {
  const colors = useColorScheme() === "dark" ? night : day;
  const [mood, feel] = useState<Mood>("idle");
  const [text, write] = useState("");
  const [answer, reply] = useState("");
  const input = useRef<TextInput>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    request.current?.abort();
    quiet();
    write("");
    reply("");
    feel("idle");
  }
  function listen() {
    reset();
    feel("listening");
  }
  async function run(command: string) {
    if (!command.trim()) return;
    input.current?.blur();
    request.current?.abort();
    const next = new AbortController();
    request.current = next;
    feel("thinking");
    try {
      const result = await previewRequest(command, "en-IN", next.signal);
      if (next.signal.aborted) return;
      reply(result);
      feel("done");
    } catch (e) {
      if (next.signal.aborted) return;
      reply("Check your Saathi API or open the Android build.");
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
                ? "Expo Go · Text preview only"
                : mood === "listening"
                  ? text
                    ? "Tap Go to send this text to your AI provider"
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
                  onChangeText={write}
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
                Use the Android build for phone actions and private server
                access.
              </Label>
            ) : null}
          </Stage>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Theme.Provider>
  );
}
