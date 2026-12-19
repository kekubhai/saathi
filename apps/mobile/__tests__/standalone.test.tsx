import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PermissionsAndroid } from "react-native";
import Home from "../screens/Home";
import { native, api, useMemory } from "../services/native";
import { stop } from "../services/assistant";

jest.mock("expo-constants", () => ({ expoConfig: { name: "Saathi" } }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: require("react-native").View,
}));
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: require("react-native").View },
  FadeInDown: { duration: jest.fn() },
  useAnimatedStyle: () => ({}),
  useSharedValue: () => ({ value: 1 }),
  cancelAnimation: jest.fn(),
}));
jest.mock("expo-modules-core", () => ({
  requireNativeModule: () => ({
    connected: () => false,
    enabled: () => false,
    addListener: () => ({ remove: jest.fn() }),
    takeTap: () => false,
    local: jest.fn(),
    stop: jest.fn(),
    state: jest.fn(),
    launch: jest.fn(async () => "dispatched"),
    speak: jest.fn(async () => {}),
    recognize: jest.fn(async () => "Open YouTube"),
  }),
}));
jest.mock("../services/native", () => ({
  ...jest.requireActual("../services/native"),
  canUseCloud: false,
  api: jest.fn(),
}));

jest.setTimeout(60000);
test("standalone first run, shortcuts, typed and voice commands, reminder review without a server", async () => {
  stop(true);
  const data = {
    prefs: {} as Record<string, string>,
    contacts: [],
    places: [],
    reminders: [] as {
      title: string;
      at: number;
      status: string;
      id: string;
      repeat: string;
    }[],
    history: [],
  };
  useMemory.setState(data, true);
  jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  jest.mocked(native.local).mockImplementation(async (op, str) => {
    const v = JSON.parse(str);
    if (op === "pref") data.prefs[v.id] = v.value;
    if (op === "remind")
      data.reminders.push({
        title: v.value,
        at: v.at,
        status: "scheduled",
        id: v.id,
        repeat: v.repeat,
      });
    return JSON.stringify(data);
  });
  const app = render(
    <QueryClientProvider client={new QueryClient()}>
      <Home />
    </QueryClientProvider>,
  );
  fireEvent.press(await app.findByText(/Start ·/));
  fireEvent.press(await app.findByText("Open settings"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_settings", "", "", 0),
  );
  fireEvent.changeText(app.getByPlaceholderText("Type a command"), "Open Maps");
  fireEvent.press(app.getByText("Continue"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "maps", "", 0),
  );
  fireEvent.press(app.getByLabelText("Tap to speak"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "youtube", "", 0),
  );
  fireEvent.press(app.getByText("Open WhatsApp"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "whatsapp", "", 0),
  );
  const now = Date.now();
  fireEvent.press(app.getByText("Remind me in 5 minutes to drink water"));
  expect(data.reminders).toHaveLength(0);
  fireEvent.press(app.getByRole("button", { name: "Confirm" }));
  expect(await app.findByText("drink water")).toBeTruthy();
  expect(data.reminders[0]?.at).toBeGreaterThanOrEqual(now + 300000);
  expect(api).not.toHaveBeenCalled();
});
