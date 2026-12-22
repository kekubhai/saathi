import { create } from "zustand";

// Live microphone state. No native import, so every screen (including Expo Go) can use it.
export const useVoice = create<{ level: number; heard: string }>(() => ({
  level: 0,
  heard: "",
}));
export const quiet = (heard = "") => useVoice.setState({ level: 0, heard });
