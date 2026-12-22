import { View } from "react-native";

// Runs every animation worklet once, so path or eye maths errors fail the test.
module.exports = {
  __esModule: true,
  default: { View, createAnimatedComponent: () => View },
  FadeInDown: { duration: () => undefined },
  useSharedValue: (value: unknown) => ({ value }),
  useAnimatedProps: (fn: () => unknown) => fn(),
  useFrameCallback: (fn: (f: { timeSincePreviousFrame: number }) => void) =>
    fn({ timeSincePreviousFrame: 16 }),
};
