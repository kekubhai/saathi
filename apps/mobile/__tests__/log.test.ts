import { api, native, useMemory } from "../services/native";
import { clearLog, log } from "../services/log";
jest.mock("expo-constants", () => ({ expoConfig: { version: "test" } }));
jest.mock("expo-modules-core", () => ({
  requireNativeModule: () => ({
    connected: () => true,
    wait: async () => {},
  }),
}));
jest.mock("../services/native", () => ({
  ...jest.requireActual("../services/native"),
  api: jest.fn(async () => ({ saved: 1 })),
  canUseCloud: true,
}));
const sent = () =>
  jest
    .mocked(api)
    .mock.calls.flatMap((c) => (c[3] as { events: any[] }).events ?? []);
const settle = () => new Promise((r) => setTimeout(r, 20));
beforeEach(async () => {
  await clearLog();
  jest.mocked(api).mockClear();
});
test("nothing is sent until the user turns the log on", async () => {
  useMemory.setState({ prefs: { cloud: "on" } });
  log("heard", { text: "open youtube" });
  await settle();
  expect(api).not.toHaveBeenCalled();
});
test("sends steps with the settings that explain them", async () => {
  useMemory.setState({ prefs: { logs: "on", sarvam: "shubh" } });
  log("heard", { text: "x".repeat(900) });
  log("ai_off");
  await settle();
  expect(sent().map((e) => e.event)).toEqual(["settings", "heard", "ai_off"]);
  expect(sent()[0].detail).toMatchObject({ ai: false, voice: "shubh" });
  expect(sent()[1].detail.text).toHaveLength(300);
  expect(native.connected()).toBe(true);
});
test("a failed upload is kept and sent with the next step", async () => {
  useMemory.setState({ prefs: { logs: "on" } });
  jest.mocked(api).mockRejectedValueOnce(Error("offline"));
  log("heard", { text: "one" });
  await settle();
  jest.mocked(api).mockClear();
  log("heard", { text: "two" });
  await settle();
  expect(
    sent()
      .map((e) => e.detail.text)
      .filter(Boolean),
  ).toEqual(["one", "two"]);
});
