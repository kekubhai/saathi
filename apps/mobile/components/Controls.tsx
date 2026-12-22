import React, { createContext, useContext } from "react";
import {
  Text,
  Pressable,
  TextInput,
  View,
  StyleSheet,
  type TextInputProps,
} from "react-native";
export const day = {
  bg: "#F8F8F4",
  ink: "#18241F",
  muted: "#53645C",
  mint: "#DDF3E8",
  green: "#176B52",
  paper: "#FFFFFF",
  red: "#A63030",
};
export const night = {
  bg: "#101C17",
  ink: "#F4FBF6",
  muted: "#B1CABE",
  mint: "#203E33",
  green: "#8CE0B6",
  paper: "#1B2B24",
  red: "#FF9898",
};
export const Theme = createContext(day);
export const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  stack: { gap: 14 },
  sheet: { padding: 18, borderRadius: 24, gap: 12 },
});
export function Label({
  children,
  size = 18,
  muted = false,
  bold = false,
}: {
  children: React.ReactNode;
  size?: number;
  muted?: boolean;
  bold?: boolean;
}) {
  const c = useContext(Theme);
  return (
    <Text
      style={{
        color: muted ? c.muted : c.ink,
        fontSize: size,
        fontWeight: bold ? "700" : "400",
        flexShrink: 1,
      }}
    >
      {children}
    </Text>
  );
}
export function Button({
  label,
  press,
  primary = false,
  danger = false,
  active = false,
}: {
  label: string;
  press: () => void;
  primary?: boolean;
  danger?: boolean;
  active?: boolean;
}) {
  const c = useContext(Theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={press}
      style={({ pressed }) => ({
        minHeight: 50,
        minWidth: 50,
        justifyContent: "center",
        paddingHorizontal: 17,
        paddingVertical: 10,
        borderRadius: 19,
        backgroundColor:
          primary || active ? "#176B52" : danger ? c.paper : c.mint,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{
          fontSize: 17,
          fontWeight: "600",
          textAlign: "center",
          color: primary || active ? "white" : danger ? c.red : c.green,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Field(props: TextInputProps) {
  const c = useContext(Theme);
  return (
    <TextInput
      accessibilityLabel={props.placeholder}
      placeholderTextColor={c.muted}
      {...props}
      style={{
        fontSize: 18,
        minHeight: 56,
        borderRadius: 18,
        padding: 14,
        color: c.ink,
        backgroundColor: c.paper,
        borderColor: c.muted,
        borderWidth: 1,
      }}
    />
  );
}
