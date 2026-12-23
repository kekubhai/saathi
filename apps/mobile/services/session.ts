import type { Exchange } from "./ai";
import { create } from "zustand";
import { Runs, type Language, type Plan } from "./policy";
import type { App, Contact, Place } from "./native";
type Turn = {
  role: string;
  text: string;
  private?: boolean;
  /** Fixed wording or an AI answer, with no saved contact, address or reminder. */
  shareable?: boolean;
};
export type Pending = {
  p: Plan;
  cloud: boolean;
  contact?: Contact;
  places?: Place[];
  place?: Place;
  step:
    | "confirm"
    | "install"
    | "destination"
    | "contact"
    | "body"
    | "location"
    | "choice"
    | "question";
};
export type SessionPhase =
  | "Idle"
  | "Listening"
  | "Thinking"
  | "Observing"
  | "Performing"
  | "Confirm"
  | "Completed"
  | "Error";
type State = {
  phase: SessionPhase;
  partial: string;
  context: Exchange[];
  speaking?: boolean;
  spokenLanguage?: Language;
  turns: Turn[];
  pending?: Pending;
  notice?: string;
  /** This phone has no offline speech. Ask before using its speech service. */
  offer?: boolean;
  /** Another app was opened, so start fresh when the user comes back. */
  launched?: boolean;
  /** Installed apps to show on screen. Kept in memory only. */
  apps?: App[];
};
export const useAssistant = create<State>(() => ({
  phase: "Idle",
  turns: [],
  partial: "",
  context: [],
}));
export const set = useAssistant.setState;
export const runs = new Runs();

// Speaking can overlap thinking or confirmation. Keep the underlying task phase
// so the notch returns to the right state after Android finishes an utterance.
export const displayPhase = (state: State) =>
  state.speaking ? "Speaking" : state.phase;
export function phase(phase: SessionPhase) {
  set({ phase });
}
export function resetSession(clear: boolean) {
  runs.cancel();
  set({
    phase: "Idle",
    partial: "",
    speaking: false,
    offer: undefined,
    launched: undefined,
    apps: undefined,
    pending: undefined,
    spokenLanguage: undefined,
    context: [],
    ...(clear ? { turns: [], notice: undefined } : {}),
  });
}
