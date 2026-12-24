import React, { useContext, useEffect } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  useAnimatedProps,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import Svg, {
  Defs,
  Ellipse,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { Theme, night } from "./Controls";
import { useVoice } from "../services/voice";

export type Mood = "idle" | "listening" | "thinking" | "done" | "error";
type Icon = React.ComponentProps<typeof Ionicons>["name"];
const APath = Animated.createAnimatedComponent(Path);
const ARect = Animated.createAnimatedComponent(Rect);
const DOCK = "#10281F";

/** Large friendly text. Bengali uses its own cut of the same typeface. */
export function Display({
  children,
  size = 34,
  color,
  center,
}: {
  children: string;
  size?: number;
  color?: string;
  center?: boolean;
}) {
  const c = useContext(Theme);
  return (
    <Text
      style={{
        fontFamily: /[\u0980-\u09ff]/.test(children) ? "BalooDa" : "Baloo",
        fontSize: size,
        lineHeight: size * 1.26,
        color: color ?? c.ink,
        textAlign: center ? "center" : "left",
      }}
    >
      {children}
    </Text>
  );
}

/** One clock and one smoothed loudness value drive everything that moves. */
function useMotion(mood: Mood, reduce?: boolean) {
  const t = useSharedValue(0);
  const level = useSharedValue(0);
  const target = useSharedValue(0);
  const busy = mood === "thinking";
  useEffect(
    () =>
      useVoice.subscribe((s) => {
        target.value = s.level;
      }),
    [target],
  );
  useFrameCallback((f) => {
    const dt = Math.min(f.timeSincePreviousFrame ?? 16, 50) / 1000;
    const rising = target.value > level.value;
    level.value +=
      (target.value - level.value) * Math.min(1, dt * (rising ? 20 : 7));
    t.value += dt * (1 + level.value * 2 + (busy ? 1.8 : 0));
  }, !reduce);
  return { t, level };
}
type Motion = ReturnType<typeof useMotion>;

function blob(
  cx: number,
  cy: number,
  r: number,
  t: number,
  soft: number,
  sharp: number,
) {
  "worklet";
  const n = 30;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k =
      r *
      (1 +
        soft * (Math.sin(2 * a + t * 0.9) + 0.7 * Math.sin(3 * a - t * 1.2)) +
        sharp * Math.sin(5 * a + t * 2.4));
    x.push(cx + Math.cos(a) * k);
    y.push(cy + Math.sin(a) * k);
  }
  const mid = (v: number[], i: number) => (v[i % n]! + v[(i + 1) % n]!) / 2;
  let d = `M${mid(x, n - 1).toFixed(1)} ${mid(y, n - 1).toFixed(1)}`;
  for (let i = 0; i < n; i++)
    d += `Q${x[i]!.toFixed(1)} ${y[i]!.toFixed(1)} ${mid(x, i).toFixed(1)} ${mid(y, i).toFixed(1)}`;
  return d + "Z";
}

/** The Saathi character: breathes when idle, swells with your voice, looks around when thinking. */
function Companion({
  mood,
  size,
  motion,
}: {
  mood: Mood;
  size: number;
  motion: Motion;
}) {
  const { t, level } = motion;
  const halo = useAnimatedProps(() => ({
    d: blob(
      100,
      100,
      78 + level.value * 15,
      t.value * 0.8,
      0.03,
      level.value * 0.05,
    ),
  }));
  const ring = useAnimatedProps(() => ({
    d: blob(
      100,
      100,
      71 + level.value * 9,
      -t.value,
      0.026,
      level.value * 0.04,
    ),
  }));
  const body = useAnimatedProps(() => ({
    d: blob(
      100,
      100,
      62 + level.value * 5,
      t.value,
      0.014,
      level.value * 0.018,
    ),
  }));
  function eye(x: number) {
    "worklet";
    const blink = t.value % 4.1;
    const open = mood === "error" ? 0.45 : mood === "listening" ? 1.12 : 1;
    const shut = blink < 0.16 ? 0.14 + Math.abs(blink - 0.08) * 8 : 1;
    const height = 19 * (open + level.value * 0.22) * Math.min(1, shut);
    const look =
      mood === "thinking"
        ? Math.sin(t.value * 0.9) * 8
        : Math.sin(t.value * 0.35) * 3;
    return {
      x: x + look,
      y: 93 - height / 2 - (mood === "thinking" ? 7 : 0),
      height,
    };
  }
  const left = useAnimatedProps(() => eye(80));
  const right = useAnimatedProps(() => eye(109));
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200">
      <Defs>
        <RadialGradient id="body" cx="36%" cy="26%" r="82%">
          <Stop offset="0" stopColor="#A5F0C9" />
          <Stop offset="0.36" stopColor="#35B283" />
          <Stop offset="0.8" stopColor="#0F6B4E" />
          <Stop offset="1" stopColor="#0A4937" />
        </RadialGradient>
        <RadialGradient id="shine" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#fff" stopOpacity="0.75" />
          <Stop offset="1" stopColor="#fff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <APath animatedProps={halo} fill="#FFB45C" opacity={0.2} />
      <APath animatedProps={ring} fill="#3DBE8D" opacity={0.28} />
      <APath animatedProps={body} fill="url(#body)" />
      <Ellipse cx={77} cy={62} rx={25} ry={14} fill="url(#shine)" />
      <Ellipse cx={66} cy={109} rx={10} ry={6.5} fill="#FFB45C" opacity={0.5} />
      <Ellipse
        cx={134}
        cy={109}
        rx={10}
        ry={6.5}
        fill="#FFB45C"
        opacity={0.5}
      />
      <ARect animatedProps={left} width={11} rx={5.5} fill="#FFFDF4" />
      <ARect animatedProps={right} width={11} rx={5.5} fill="#FFFDF4" />
      <Path
        d={
          mood === "error"
            ? "M92 119Q100 114 108 119"
            : "M90 114Q100 123 110 114"
        }
        stroke="#FFFDF4"
        strokeWidth={4}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

export function Mascot({ size, reduce }: { size: number; reduce?: boolean }) {
  return (
    <Companion mood="idle" size={size} motion={useMotion("idle", reduce)} />
  );
}

function Line({
  motion,
  width,
  color,
  speed,
  waves,
  gain,
}: {
  motion: Motion;
  width: number;
  color: string;
  speed: number;
  waves: number;
  gain: number;
}) {
  const props = useAnimatedProps(() => {
    const n = 44;
    const amp = (3 + motion.level.value * 52) * gain;
    let d = "";
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const edge = Math.sin(Math.PI * p);
      const y =
        60 +
        Math.sin(p * waves * Math.PI * 2 + motion.t.value * speed) *
          amp *
          edge *
          edge;
      d += (i ? "L" : "M") + (p * width).toFixed(1) + " " + y.toFixed(1);
    }
    return { d };
  });
  return (
    <APath
      animatedProps={props}
      stroke={color}
      strokeWidth={3.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}
/** Height follows the real microphone level. Silence is a calm ripple, never a fake bounce. */
function Ribbon({ motion, width }: { motion: Motion; width: number }) {
  const c = useContext(Theme);
  return (
    <Svg width={width} height={120} accessible={false}>
      <Line
        motion={motion}
        width={width}
        color="#FFB45C"
        speed={2.1}
        waves={1.6}
        gain={0.75}
      />
      <Line
        motion={motion}
        width={width}
        color="#59CDA0"
        speed={-2.7}
        waves={2.3}
        gain={0.6}
      />
      <Line
        motion={motion}
        width={width}
        color={c.green}
        speed={3.3}
        waves={2}
        gain={1}
      />
    </Svg>
  );
}

function Backdrop({ mood }: { mood: Mood }) {
  const dark = useContext(Theme) === night;
  const warm = mood === "error" ? "#F08A6B" : "#FFB45C";
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <RadialGradient id="a" cx="50%" cy="24%" r="62%">
          <Stop
            offset="0"
            stopColor={dark ? "#1E6B50" : "#A9E8CB"}
            stopOpacity={dark ? 0.6 : 0.75}
          />
          <Stop
            offset="1"
            stopColor={dark ? "#101C17" : "#F8F8F4"}
            stopOpacity="0"
          />
        </RadialGradient>
        <RadialGradient id="b" cx="88%" cy="100%" r="66%">
          <Stop
            offset="0"
            stopColor={warm}
            stopOpacity={mood === "idle" ? 0.2 : 0.38}
          />
          <Stop offset="1" stopColor={warm} stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#a)" />
      <Rect width="100%" height="100%" fill="url(#b)" />
    </Svg>
  );
}

function Round({
  icon,
  label,
  press,
  big,
  hot,
}: {
  icon: Icon;
  label: string;
  press: () => void;
  big?: boolean;
  hot?: boolean;
}) {
  const size = big ? 84 : 56;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={press}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: hot ? "#FFB45C" : big ? "#2FA97B" : "transparent",
        transform: [{ scale: pressed ? 0.93 : 1 }],
      })}
    >
      <Ionicons
        name={icon}
        size={big ? 36 : 26}
        color={hot ? "#3A2204" : "#F4FBF6"}
      />
    </Pressable>
  );
}

export type Chip = { icon: Icon; label: string; press: () => void };
type Props = {
  sessionActive?: boolean;
  compact?: boolean;
  mood: Mood;
  reduce?: boolean;
  /** Small line: greeting when idle, progress when active. */
  status: string;
  /** Main line: the question, your live words, or the answer. */
  title: string;
  /** What you said, shown above the answer. */
  said?: string;
  chips?: Chip[];
  micLabel: string;
  mic: () => void;
  left: { icon: Icon; label: string; press: () => void };
  right: { icon: Icon; label: string; press: () => void };
  conversation?: React.ReactNode;
  children?: React.ReactNode;
};
export function Stage({
  sessionActive = false,
  compact = false,
  mood,
  reduce,
  status,
  title,
  said,
  chips,
  micLabel,
  mic,
  left,
  right,
  conversation,
  children,
}: Props) {
  const c = useContext(Theme);
  const { width, height } = useWindowDimensions();
  const motion = useMotion(mood, reduce);
  const idle = mood === "idle";
  const active = mood === "listening" || mood === "thinking";
  const size = Math.min(
    width * (active ? 0.74 : 0.56),
    height * (active ? 0.34 : 0.26),
    compact ? Math.min(155, height * 0.18) : 320,
  );
  return (
    <View style={{ flex: 1 }}>
      <Backdrop mood={mood} />
      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: idle ? "center" : "flex-start",
          paddingHorizontal: 26,
          paddingVertical: 12,
          gap: 14,
          width: "100%",
          maxWidth: 560,
          alignSelf: "center",
        }}
      >
        {conversation || (
          <>
            <View style={{ alignItems: "center" }}>
              <Companion mood={mood} size={size} motion={motion} />
            </View>
            {said ? (
              <Text style={{ color: c.muted, fontSize: 18 }}>“{said}”</Text>
            ) : null}
            <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
              {idle ? (
                <Text
                  style={{ color: c.muted, fontSize: 18, textAlign: "center" }}
                >
                  {status}
                </Text>
              ) : null}
              <Display
                size={title.length > 90 ? 24 : idle ? 31 : 32}
                center={idle}
              >
                {title}
              </Display>
              {!idle && status ? (
                <Text
                  style={{
                    color: mood === "error" ? c.red : c.green,
                    fontSize: 18,
                    fontWeight: "600",
                  }}
                >
                  {status}
                </Text>
              ) : null}
            </View>
          </>
        )}
        {chips ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 10,
              marginTop: 8,
            }}
          >
            {chips.map((x) => (
              <Pressable
                key={x.label}
                accessibilityRole="button"
                accessibilityLabel={x.label}
                onPress={x.press}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 9,
                  minHeight: 50,
                  paddingHorizontal: 18,
                  borderRadius: 25,
                  backgroundColor: c.paper,
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Ionicons name={x.icon} size={21} color={c.green} />
                <Text style={{ color: c.ink, fontSize: 17, fontWeight: "600" }}>
                  {x.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {children}
      </ScrollView>
      <View style={{ alignItems: "center", paddingBottom: 14 }}>
        {active ? (
          <Ribbon motion={motion} width={Math.min(width, 560)} />
        ) : null}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            width: Math.min(width - 72, 320),
            height: 68,
            marginTop: 12,
            paddingHorizontal: 12,
            borderRadius: 34,
            backgroundColor: DOCK,
          }}
        >
          <Round {...left} />
          <Round
            big
            hot={sessionActive || mood === "listening"}
            icon={sessionActive || active ? "stop" : "mic"}
            label={micLabel}
            press={mic}
          />
          <Round {...right} />
        </View>
      </View>
    </View>
  );
}
