import { fireEvent, render } from "@testing-library/react-native";
import { VoiceNotch } from "../components/VoiceNotch";
import { quiet } from "../services/voice";
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
test("notch activates voice, shows partial words and stops every active phase", () => {
  const mic = jest.fn(),
    stop = jest.fn(),
    expand = jest.fn();
  const props = { mic, stop, expand, reduce: true };
  quiet("open maps");
  const view = render(<VoiceNotch {...props} mood="idle" />);
  fireEvent.press(view.getByLabelText("Saathi · Start voice"));
  fireEvent(view.getByRole("button"), "longPress");
  expect(expand).toHaveBeenCalled();
  view.rerender(<VoiceNotch {...props} mood="listening" />);
  expect(view.getByText("open maps")).toBeTruthy();
  fireEvent.press(view.getByLabelText("Listening · Stop"));
  for (const phase of ["Thinking", "Observing", "Performing"] as const) {
    view.rerender(<VoiceNotch {...props} mood="thinking" phase={phase} />);
    fireEvent.press(
      view.getByLabelText(
        (phase === "Performing" ? "Acting" : phase) + " · Stop",
      ),
    );
  }
  view.rerender(<VoiceNotch {...props} mood="done" speaking />);
  fireEvent.press(view.getByLabelText("Speaking · Stop"));
  expect(stop).toHaveBeenCalledTimes(5);
  expect(mic).toHaveBeenCalledTimes(1);
  view.rerender(<VoiceNotch {...props} mood="error" />);
  expect(view.getByText("Try again")).toBeTruthy();
});
