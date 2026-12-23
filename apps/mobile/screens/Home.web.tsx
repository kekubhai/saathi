import React, { useEffect, useRef, useState } from "react";
import { View, useColorScheme } from "react-native";
import {
  Button,
  Field,
  Label,
  Theme,
  day,
  night,
} from "../components/Controls";
import { VoiceNotch } from "../components/VoiceNotch";
import { Stage, type Mood } from "../components/Stage";
import { previewRequest } from "../services/preview";
import { type Language } from "../services/policy";
import { quiet, useVoice } from "../services/voice";

type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognizer = {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (e: { results: ArrayLike<Result> }) => void;
  onerror: () => void;
  onend: () => void;
};
type Engine = new () => Recognizer;
const copy = {
  "en-IN": ["What can I do for you?", "I’m listening…"],
  "hi-IN": ["आज क्या करना है?", "बोलिए, मैं सुन रहा हूँ…"],
  "bn-IN": ["আজ কী করতে হবে?", "বলুন, শুনছি…"],
} as const;
const order = ["en-IN", "hi-IN", "bn-IN"] as const;
const label = { "en-IN": "English", "hi-IN": "हिन्दी", "bn-IN": "বাংলা" };

/** Reads real loudness from the microphone while recognition runs. */
async function meter(live: () => boolean) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audio = new AudioContext();
    const probe = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(probe);
    const data = new Uint8Array(probe.fftSize);
    const tick = () => {
      if (!live()) {
        stream.getTracks().forEach((t) => t.stop());
        void audio.close();
        quiet(useVoice.getState().heard);
        return;
      }
      probe.getByteTimeDomainData(data);
      const sum = data.reduce((n, v) => n + (v / 128 - 1) ** 2, 0);
      useVoice.setState({
        level: Math.min(1, Math.sqrt(sum / data.length) * 5),
      });
      requestAnimationFrame(tick);
    };
    tick();
  } catch {
    // Recognition still works without a level. The ribbon stays calm.
  }
}

export default function BrowserHome() {
  const colors = useColorScheme() === "dark" ? night : day;
  const [lang, language] = useState<Language>("en-IN");
  const [mood, feel] = useState<Mood>("idle");
  const [answer, reply] = useState("");
  const [typing, type] = useState(false);
  const [text, write] = useState("");
  const heard = useVoice((s) => s.heard);
  const active = useRef<Recognizer | null>(null);
  const [title, listening] = copy[lang];
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      const r = active.current;
      active.current = null;
      r?.abort();
      request.current?.abort();
    },
    [],
  );
  function finish(message: string, next: Mood) {
    active.current = null;
    reply(message);
    feel(next);
  }
  async function preview(command: string) {
    type(false);
    write("");
    active.current = null;
    quiet(command);
    request.current?.abort();
    const next = new AbortController();
    request.current = next;
    feel("thinking");
    try {
      const result = await previewRequest(command, lang, next.signal);
      if (!next.signal.aborted) finish(result, "done");
    } catch {
      if (!next.signal.aborted)
        finish("Check your Saathi API connection.", "error");
    }
  }
  function reset() {
    request.current?.abort();
    const r = active.current;
    active.current = null;
    r?.abort();
    quiet();
    type(false);
    feel("idle");
  }
  function speak() {
    if (active.current) return active.current.stop();
    const w = window as Window & {
      SpeechRecognition?: Engine;
      webkitSpeechRecognition?: Engine;
    };
    const Engine = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Engine || !window.isSecureContext)
      return finish(
        "Voice needs Chrome or Edge on localhost or HTTPS.",
        "error",
      );
    try {
      const r = new Engine();
      active.current = r;
      r.lang = lang;
      r.interimResults = true;
      r.onresult = (e) => {
        if (active.current !== r) return;
        const all = Array.from(e.results);
        const words = all.map((x) => x[0]?.transcript ?? "").join("");
        useVoice.setState({ heard: words });
        if (all.at(-1)?.isFinal) preview(words);
      };
      const silent = () => {
        if (active.current === r)
          finish("I didn’t catch that. Tap the mic and try again.", "error");
      };
      r.onerror = silent;
      r.onend = silent;
      quiet();
      type(false);
      r.start();
      feel("listening");
      void meter(() => active.current === r);
    } catch {
      finish("Microphone unavailable. Check browser permissions.", "error");
    }
  }
  const idle = mood === "idle";
  return (
    <Theme.Provider value={colors}>
      <View
        style={{ height: "100%", minHeight: 560, backgroundColor: colors.bg }}
      >
        <View style={{ paddingTop: 12 }}>
          <VoiceNotch mood={mood} language={lang} mic={speak} stop={reset} />
        </View>
        <Stage
          mood={mood}
          status={
            idle
              ? "AI preview · Requests go to your provider"
              : mood === "listening" && !heard
                ? listening
                : ""
          }
          title={
            idle ? title : mood === "listening" ? heard || listening : answer
          }
          said={mood === "done" || mood === "error" ? heard : undefined}
          chips={
            idle && !typing
              ? [
                  {
                    icon: "language-outline",
                    label: label[lang],
                    press: () =>
                      language(
                        order[(order.indexOf(lang) + 1) % order.length]!,
                      ),
                  },
                ]
              : undefined
          }
          micLabel={mood === "listening" ? "Finish" : "Tap to speak"}
          mic={speak}
          left={{ icon: "close", label: "Close", press: reset }}
          right={{
            icon: "keypad-outline",
            label: "Type",
            press: () => {
              reset();
              type(!typing);
            },
          }}
        >
          {typing ? (
            <>
              <Field
                autoFocus
                placeholder="Type a command"
                value={text}
                maxLength={320}
                onChangeText={write}
                onSubmitEditing={() => preview(text)}
              />
              <Button primary label="Try it" press={() => preview(text)} />
            </>
          ) : null}
          {mood === "done" ? (
            <Label muted size={16}>
              This preview only shows what I understood. The Android app does
              it.
            </Label>
          ) : null}
        </Stage>
      </View>
    </Theme.Provider>
  );
}
