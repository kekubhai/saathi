import React, { useEffect, useRef } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Mood } from "./Stage";
import { useVoice } from "../services/voice";
import type { Language } from "../services/policy";
import type { SessionPhase } from "../services/session";

const labels = {
  "en-IN": {
    Idle: "Saathi",
    Listening: "Listening",
    Thinking: "Thinking",
    Speaking: "Speaking",
    start: "Start voice",
    stop: "Stop",
    Observing: "Observing",
    Performing: "Acting",
    Error: "Try again",
    Confirm: "Review",
    Completed: "Saathi",
  },
  "hi-IN": {
    Idle: "साथी",
    Listening: "सुन रहा हूँ",
    Thinking: "सोच रहा हूँ",
    Speaking: "बोल रहा हूँ",
    start: "बोलें",
    stop: "रोकें",
    Observing: "देख रहा हूँ",
    Performing: "काम जारी",
    Error: "फिर बोलें",
    Confirm: "जाँचें",
    Completed: "साथी",
  },
  "bn-IN": {
    Idle: "সাথী",
    Listening: "শুনছি",
    Thinking: "ভাবছি",
    Speaking: "বলছি",
    start: "বলুন",
    stop: "থামুন",
    Observing: "দেখছি",
    Performing: "কাজ চলছে",
    Error: "আবার বলুন",
    Confirm: "দেখুন",
    Completed: "সাথী",
  },
} as const;

const previewPhases: Record<Mood, SessionPhase> = {
  idle: "Idle",
  listening: "Listening",
  thinking: "Thinking",
  done: "Completed",
  error: "Error",
};

type Props = {
  mood: Mood;
  phase?: SessionPhase;
  language?: Language;
  speaking?: boolean;
  reduce?: boolean;
  mic: () => void;
  stop: () => void;
  expand?: () => void;
};

/** Stays above the scroll area, inside the display cutout's safe inset. */
export function VoiceNotch({
  mood,
  phase,
  language = "en-IN",
  speaking,
  reduce,
  mic,
  stop,
  expand,
}: Props) {
  const state = speaking ? "Speaking" : (phase ?? previewPhases[mood]);
  const listening = state === "Listening";
  const busy = [
    "Listening",
    "Thinking",
    "Speaking",
    "Performing",
    "Observing",
  ].includes(state);
  const { level, heard } = useVoice();
  const accent = listening
    ? "#FFBD72"
    : speaking
      ? "#BFB5FF"
      : mood === "error"
        ? "#FF9C87"
        : "#80E9B9";
  const words = labels[language];
  const label = words[state];
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduce) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.88);
    const spring = Animated.spring(scale, {
      toValue: 1,
      stiffness: 300,
      damping: 20,
      mass: 0.85,
      useNativeDriver: true,
    });
    spring.start();
    return () => spring.stop();
  }, [scale, reduce, label]);
  return (
    <Animated.View
      style={{
        alignSelf: "center",
        maxWidth: "100%",
        flexShrink: 1,
        transform: [{ scale }],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + " · " + (busy ? words.stop : words.start)}
        accessibilityHint={
          expand ? "Hold to view this conversation" : undefined
        }
        accessibilityLiveRegion="polite"
        onPress={busy ? stop : mic}
        onLongPress={expand}
        style={({ pressed }) => ({
          minHeight: 48,
          maxWidth: 320,
          paddingLeft: 17,
          paddingRight: 8,
          paddingVertical: 7,
          gap: 11,
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          borderRadius: 32,
          backgroundColor: pressed ? "#1E3831" : "#080D0C",
          borderWidth: 1,
          borderColor: "#294138",
          elevation: 4,
        })}
      >
        <View
          style={{
            flexDirection: "row",
            gap: 2.5,
            alignItems: "center",
            height: 26,
          }}
        >
          {[6, 14, 21, 11, 16, 6].map((h, i) => (
            <View
              key={i}
              style={{
                width: 3,
                borderRadius: 2,
                backgroundColor: accent,
                height:
                  listening && !reduce
                    ? 4 + h * level
                    : busy && !speaking && !listening
                      ? 4
                      : h,
              }}
            />
          ))}
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: "#F7FFF9", fontSize: 16, fontWeight: "600" }}
          >
            {label}
          </Text>
          {listening && !!heard && (
            <Text
              numberOfLines={1}
              ellipsizeMode="head"
              style={{ color: accent, fontSize: 13 }}
            >
              {heard}
            </Text>
          )}
        </View>
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: accent,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Ionicons name={busy ? "stop" : "mic"} color="#0C251D" size={18} />
        </View>
      </Pressable>
    </Animated.View>
  );
}
