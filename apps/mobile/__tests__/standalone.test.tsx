import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PermissionsAndroid } from "react-native";
import Home from "../screens/Home";
import { useVoice } from "../services/voice";
import { native, api, useMemory } from "../services/native";
import { stop } from "../services/assistant";

jest.mock("expo-constants", () => ({ expoConfig: { name: "Saathi" } }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: require("react-native").View,
}));
jest.mock("react-native-reanimated", () => require("../test-support/motion"));
jest.mock("expo-modules-core", () => ({
  requireNativeModule: () => ({
    connected: () => false,
    startLive: jest.fn(),
    isLive: () => false,
    guide: jest.fn(),
    canOverlay: () => false,
    notchRunning: () => false,
    canReadContacts: () => false,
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
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  const app = render(
    <QueryClientProvider client={client}>
      <Home />
    </QueryClientProvider>,
  );
  const orb = await app.findByText("Tap to speak");
  expect(native.recognize).not.toHaveBeenCalled();
  expect(app.queryByPlaceholderText("Type a command")).toBeNull();
  fireEvent.press(orb);
  await waitFor(() =>
    expect(native.recognize).toHaveBeenCalledWith("en-IN", false),
  );
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "youtube", "", 0),
  );
  jest.mocked(native.launch).mockClear();
  expect(await app.findByText("Opening YouTube.")).toBeTruthy();
  fireEvent.press(app.getByLabelText("Close"));
  fireEvent.press(app.getByLabelText("Settings"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_settings", "", "", 0),
  );
  fireEvent.press(app.getByLabelText("Close"));
  fireEvent.press(app.getByLabelText("Type"));
  fireEvent.changeText(app.getByPlaceholderText("Type a command"), "Open Maps");
  fireEvent.press(app.getByText("Continue"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "maps", "", 0),
  );
  fireEvent.press(app.getByLabelText("Tap to speak"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "youtube", "", 0),
  );
  fireEvent.press(await app.findByLabelText("Close"));
  fireEvent.press(app.getByLabelText("WhatsApp"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "whatsapp", "", 0),
  );
  const now = Date.now();
  fireEvent.press(await app.findByLabelText("Close"));
  fireEvent.press(app.getByLabelText("Type"));
  fireEvent.changeText(
    app.getByPlaceholderText("Type a command"),
    "Remind me in 5 minutes to drink water",
  );
  fireEvent.press(app.getByText("Continue"));
  expect(data.reminders).toHaveLength(0);
  fireEvent.press(await app.findByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(data.reminders).toHaveLength(1));
  fireEvent.press(await app.findByLabelText("Close"));
  fireEvent.press(app.getByLabelText("More"));
  expect(await app.findByText("drink water")).toBeTruthy();
  expect(data.reminders[0]?.at).toBeGreaterThanOrEqual(now + 300000);
  // Words appear while the user is still speaking.
  fireEvent.press(app.getByLabelText("More"));
  let finish!: (text: string) => void;
  jest.mocked(native.recognize).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.press(app.getByLabelText("Tap to speak"));
  expect(await app.findByText("I’m listening…")).toBeTruthy();
  act(() => useVoice.setState({ heard: "open insta", level: 0.8 }));
  // The compact notch and large transcript show the same words.
  expect(app.getAllByText("open insta")).toHaveLength(2);
  await act(async () => finish("open instagram"));
  await waitFor(() =>
    expect(native.launch).toHaveBeenCalledWith("open_app", "instagram", "", 0),
  );
  // A phone without offline speech asks once, then listens straight away.
  fireEvent.press(await app.findByLabelText("Close"));
  jest
    .mocked(native.recognize)
    .mockRejectedValueOnce(Object.assign(Error(), { code: "OFFLINE" }));
  fireEvent.press(app.getByLabelText("Tap to speak"));
  fireEvent.press(await app.findByText("Turn on voice"));
  await waitFor(() =>
    expect(native.recognize).toHaveBeenLastCalledWith("en-IN", true),
  );
  expect(data.prefs.online).toBe("on");
  expect(await app.findByText("Opening YouTube.")).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
  app.unmount();
  client.clear();
});
