import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import { Button } from "../components/Controls";
jest.mock("react-native-reanimated", () => ({}));
test("Stop is labelled and interactive", () => {
  const press = jest.fn();
  const ui = render(<Button label="Stop" press={press} danger />);
  fireEvent.press(ui.getByRole("button", { name: "Stop" }));
  expect(press).toHaveBeenCalledTimes(1);
});
