import { isRunningInExpoGo } from "expo";

// Router evaluates every route during discovery. Keep the native screen
// behind this check so Expo Go never loads the custom Kotlin bridge.
const Home: typeof import("../screens/Home").default = isRunningInExpoGo()
  ? require("../screens/ExpoGo").default
  : require("../screens/Home").default;

export default Home;
