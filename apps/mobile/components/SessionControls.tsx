import React, { useContext } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, Label, Theme, styles } from "./Controls";
import type { LiveState } from "../services/session";
import type { LiveMode } from "../services/native";

const modes = [
  {
    id: "voice",
    label: "Voice only",
    icon: "mic-outline",
    start: "Start live voice",
    hint: "Keep talking across apps. No screen images are shared.",
  },
  {
    id: "app",
    label: "One app",
    icon: "apps-outline",
    start: "Share one app with voice",
    hint: "Share an image of the selected app with each request. Voice stays on when you switch apps.",
  },
  {
    id: "screen",
    label: "Full screen",
    icon: "phone-portrait-outline",
    start: "Share entire screen with voice",
    hint: "Requests can include your entire screen, including private messages and notifications.",
  },
] as const;

/** Shows what a live session shares, with a stop button. Pick a sharing mode when it is off. */
export function SessionControls({
  live,
  mode,
  choose,
  start,
  end,
}: {
  live?: LiveState;
  mode: LiveMode;
  choose: (mode: LiveMode) => void;
  start: () => void;
  end: () => void;
}) {
  const c = useContext(Theme);
  const selection = modes.find((m) => m.id === mode)!;
  if (live) {
    return (
      <View style={[styles.sheet, { backgroundColor: c.paper }]}>
        <View style={styles.row}>
          <Ionicons name="radio-outline" size={21} color={c.green} />
          <Label bold size={17}>
            {live === "connecting"
              ? "Starting voice…"
              : live === "paused"
                ? "Paused while other sound plays"
                : live === "screen"
                  ? "Listening · Full screen"
                  : live === "app"
                    ? "Listening · One app"
                    : "Listening · Voice only"}
          </Label>
        </View>
        <Label size={15} muted>
          {mode === "app" && live === "live"
            ? "Return to the selected app to share its image. "
            : mode === "screen" && live === "live"
              ? "Full-screen images resume outside Saathi. "
              : ""}
          Keep talking in any app. Say “stop listening” to end.
        </Label>
        <Button danger label="Stop session" press={end} />
      </View>
    );
  }
  return (
    <View style={[styles.sheet, { backgroundColor: c.paper, gap: 14 }]}>
      <View
        style={{ flexDirection: "row", gap: 4 }}
        accessibilityRole="radiogroup"
      >
        {modes.map((item) => {
          const selected = item.id === mode;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityLabel={item.label}
              accessibilityState={{ checked: selected }}
              onPress={() => choose(item.id)}
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                minHeight: 68,
                paddingVertical: 9,
                gap: 5,
                borderRadius: 16,
                backgroundColor: selected ? c.mint : c.bg,
              }}
            >
              <Ionicons
                name={item.icon}
                size={21}
                color={selected ? c.green : c.muted}
              />
              <Text
                style={{
                  textAlign: "center",
                  color: selected ? c.green : c.muted,
                  fontSize: 14,
                  fontWeight: selected ? "700" : "500",
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Label size={15} muted>
        {selection.hint}
      </Label>
      <Button primary label={selection.start} press={start} />
    </View>
  );
}
