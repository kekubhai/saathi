import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import { SessionControls } from "../components/SessionControls";
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

test("choosing full screen is separate from starting a session", () => {
  const props = {
    choose: jest.fn(),
    start: jest.fn(),
    end: jest.fn(),
    contacts: false,
    allowContacts: jest.fn(),
    overlay: false,
    settings: jest.fn(),
  };
  const view = render(<SessionControls {...props} mode="voice" live="off" />);
  expect(view.getByText("Start live voice")).toBeTruthy();
  fireEvent.press(view.getByText("Full screen"));
  expect(props.choose).toHaveBeenCalledWith("screen");
  expect(props.start).not.toHaveBeenCalled();
  view.rerender(<SessionControls {...props} mode="screen" live="off" />);
  expect(view.getByText(/private messages and notifications/)).toBeTruthy();
  fireEvent.press(view.getByText("Share entire screen with voice"));
  expect(props.start).toHaveBeenCalledTimes(1);
  view.rerender(<SessionControls {...props} mode="screen" live="screen" />);
  expect(view.getByText("Listening · Full screen")).toBeTruthy();
  fireEvent.press(view.getByText("Stop session"));
  expect(props.end).toHaveBeenCalledTimes(1);
});

test("hiding a shared app preserves a voice stop control", () => {
  const props = {
    choose: jest.fn(),
    start: jest.fn(),
    end: jest.fn(),
    contacts: true,
    allowContacts: jest.fn(),
    overlay: true,
    settings: jest.fn(),
  };
  const view = render(<SessionControls {...props} mode="app" live="app" />);
  expect(view.getByText("Listening · One app")).toBeTruthy();
  view.rerender(<SessionControls {...props} mode="app" live="live" />);
  expect(view.getByText("Listening · Voice only")).toBeTruthy();
  expect(view.getByText(/Return to the selected app/)).toBeTruthy();
  expect(props.end).not.toHaveBeenCalled();
  fireEvent.press(view.getByText("Stop session"));
  expect(props.end).toHaveBeenCalledTimes(1);
});
