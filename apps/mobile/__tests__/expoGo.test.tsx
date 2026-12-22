import React from "react";
import { act, render, fireEvent, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import * as Launcher from "expo-intent-launcher";
import Home from "../app/index";

jest.mock("expo-intent-launcher", () => ({ openApplication: jest.fn() }));
jest.mock("expo", () => ({ isRunningInExpoGo: () => true }));
jest.mock("../services/native", () => {
  throw new Error("Expo Go cannot load the Saathi bridge");
});
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: require("react-native").View,
}));
jest.mock("react-native-reanimated", () => require("../test-support/motion"));

const open = jest.mocked(Launcher.openApplication);
beforeEach(() => {
  open.mockReset();
  jest.spyOn(Linking, "openURL").mockReset().mockResolvedValue(true);
});

test("Expo Go opens WhatsApp from one tap", async () => {
  const screen = render(<Home />);
  fireEvent.press(screen.getByLabelText("WhatsApp"));
  expect(await screen.findByText("Opening WhatsApp.")).toBeTruthy();
  expect(open).toHaveBeenCalledWith("com.whatsapp");
});

test("Expo Go falls back to the WhatsApp link when the package is hidden", async () => {
  open.mockImplementation(() => {
    throw Error("not visible");
  });
  const screen = render(<Home />);
  fireEvent.press(screen.getByLabelText("WhatsApp"));
  expect(await screen.findByText("Opening WhatsApp.")).toBeTruthy();
  expect(open).toHaveBeenCalledWith("com.whatsapp.w4b");
  expect(Linking.openURL).toHaveBeenCalledWith("whatsapp://send");
});

test("dictated words run by themselves after a pause", async () => {
  jest.useFakeTimers();
  const screen = render(<Home />);
  fireEvent.press(screen.getByLabelText("Tap to speak"));
  fireEvent.changeText(
    screen.getByLabelText("Your command"),
    "please open the whatsapp app",
  );
  expect(open).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(1600);
  });
  jest.useRealTimers();
  await waitFor(() => expect(open).toHaveBeenCalledWith("com.whatsapp"));
});
