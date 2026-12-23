import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PermissionsAndroid } from "react-native";
import Home from "../screens/Home";
import { useVoice } from "../services/voice";
import { native, api, useMemory, normalizeServer } from "../services/native";
import { stop } from "../services/assistant";

jest.mock("expo-constants", () => ({
  expoConfig: { name: "Saathi", extra: { overlayOnly: true } },
}));
jest.mock("expo-secure-store", () => ({ deleteItemAsync: jest.fn() }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: require("react-native").View,
}));
jest.mock("react-native-reanimated", () => require("../test-support/motion"));
jest.mock("expo-modules-core", () => ({
  requireNativeModule: () => ({
    isLive: () => false,
    canOverlay: () => true,
    canReadContacts: () => false,
    notchRunning: () => false,
    setNotch: jest.fn(async () => {}),
    enabled: () => false,
    addListener: () => ({ remove: jest.fn() }),
    takeTap: () => false,
    local: jest.fn(),
    stop: jest.fn(),
    guide: jest.fn(),
    state: jest.fn(),
    launch: jest.fn(async () => "dispatched"),
    speak: jest.fn(async () => {}),
    recognize: jest.fn(async () => "Open YouTube"),
  }),
}));
jest.mock("../services/native", () => ({
  ...jest.requireActual("../services/native"),
  api: jest.fn(),
  serverAddress: (p: Record<string, string>) => p.server || "",
}));

jest.setTimeout(60000);
test("first run without AI cannot execute fabricated commands", async () => {
  stop(true);
  const data = {
    prefs: {} as Record<string, string>,
    contacts: [],
    places: [],
    reminders: [],
    history: [],
  };
  useMemory.setState(data, true);
  jest.mocked(native.local).mockImplementation(async (op, str) => {
    const v = JSON.parse(str);
    if (op === "pref") data.prefs[v.id] = v.value;
    return JSON.stringify(data);
  });
  jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  const client = new QueryClient();
  const app = render(
    <QueryClientProvider client={client}>
      <Home />
    </QueryClientProvider>,
  );
  fireEvent.press(await app.findByText("Tap to speak"));
  expect(await app.findByText(/Connect your Saathi server/)).toBeTruthy();
  expect(native.launch).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
  app.unmount();
  client.clear();
});
test("preview supports a floating notch without accessibility and offers only HTTPS servers", async () => {
  stop(true);
  const data = {
    prefs: { setup: "yes" } as Record<string, string>,
    contacts: [],
    places: [],
    reminders: [],
    history: [],
  };
  useMemory.setState(data, true);
  jest.mocked(native.local).mockImplementation(async (op, body) => {
    const { id, value } = JSON.parse(body);
    if (op === "pref") data.prefs[id] = value;
    return JSON.stringify(data);
  });
  const client = new QueryClient();
  const app = render(
    <QueryClientProvider client={client}>
      <Home />
    </QueryClientProvider>,
  );
  expect(await app.findByLabelText("Saathi · Start voice")).toBeTruthy();
  fireEvent.press(app.getByLabelText("Assistant settings"));
  expect(app.queryByText("Accessibility setup")).toBeNull();
  expect(app.getByText("Floating voice notch")).toBeTruthy();
  jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  fireEvent.press(app.getByText("Show voice notch"));
  expect(await app.findByText("Hide voice notch")).toBeTruthy();
  expect(native.setNotch).toHaveBeenCalledWith(true, false);
  fireEvent.press(app.getByText("Hide voice notch"));
  await waitFor(() =>
    expect(native.setNotch).toHaveBeenCalledWith(false, false),
  );
  expect(app.queryByText(/AI answers and commands/)).toBeNull();
  fireEvent.changeText(
    app.getByPlaceholderText("https://your-saathi-server.example"),
    "https://api.example.org/",
  );
  fireEvent.press(app.getByText("Save server"));
  expect(await app.findByText(/AI answers and commands · Off/)).toBeTruthy();
  expect(data.prefs.server).toBe("https://api.example.org");
  fireEvent.press(app.getByText("Forget server"));
  await waitFor(() => expect(data.prefs.server).toBe(""));
  expect(app.queryByText(/AI answers and commands/)).toBeNull();
  app.unmount();
  client.clear();
});
test.each([
  "http://127.0.0.1:8080",
  "https://key@example.org",
  "https://api.example.org/path",
  "https://example.org?token=secret",
  "sk-fake",
])("reject unsafe server value %s", (text) => {
  expect(normalizeServer(text)).toBe("");
});
