import React, { useContext } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button, Label, Theme, styles } from "./Controls";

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
export type Mode = (typeof modes)[number]["id"];
export type LiveState = "off" | "connecting" | "live" | "screen" | "app";

export function SessionControls({
  live,
  mode,
  choose,
  start,
  end,
  contacts,
  allowContacts,
  overlay,
  settings,
}: {
  live: LiveState;
  mode: Mode;
  choose: (mode: Mode) => void;
  start: () => void;
  end: () => void;
  contacts: boolean;
  allowContacts: () => void;
  overlay: boolean;
  settings: () => void;
}) {
  const c = useContext(Theme);
  const selection = modes.find((m) => m.id === mode)!;
  if (live !== "off") {
    return (
      <View style={[styles.sheet, { backgroundColor: c.paper }]}>
        <View style={styles.row}>
          <Ionicons name="radio-outline" size={21} color={c.green} />
          <Label bold size={17}>
            {live === "connecting"
              ? "Connecting voice…"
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
          Interrupt anytime. Say “cancel” to drop a task or “stop listening” to
          end.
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
      {(!contacts || !overlay) && (
        <View style={styles.row}>
          {!contacts && (
            <Pressable
              accessibilityRole="button"
              onPress={allowContacts}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: c.green, fontWeight: "600", fontSize: 15 }}>
                Enable contact matching
              </Text>
            </Pressable>
          )}
          {!overlay && (
            <Pressable
              accessibilityRole="button"
              onPress={settings}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: c.green, fontWeight: "600", fontSize: 15 }}>
                Set up notch
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}
