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

jest.mock("../services/preview", () => ({
  previewRequest: jest.fn(async () => "A live result"),
}));
test("Expo Go waits for explicit submission and never loads the Android executor", async () => {
  const screen = render(<Home />);
  fireEvent.press(screen.getByLabelText("Tap to speak"));
  fireEvent.changeText(screen.getByLabelText("Your command"), "question");
  fireEvent.press(screen.getByText("Go"));
  expect(await screen.findByText("A live result")).toBeTruthy();
});
