import type { Plan, Language } from "../policy";

// Future capability boundaries only. An ordinary voice session has no way to
// obtain a ScreenGrant or create a screen stream. No capture service is registered.
declare const screenGrant: unique symbol;
export type ScreenGrant = {
  readonly [screenGrant]: true;
  readonly sessionId: string;
};
export type Observation = {
  application: string;
  observedAt: number;
  labels: readonly string[];
  interactions: readonly ("back" | "scroll" | "read")[];
  frame?: Uint8Array;
};
export interface ScreenSource {
  // Implementation must own Android's projection consent, visible foreground
  // service and teardown on revocation, cancellation or device lock.
  start(grant: ScreenGrant, signal: AbortSignal): AsyncIterable<Observation>;
  stop(): Promise<void>;
}
export interface SamplingPolicy {
  decide(change: {
    sensitive: boolean;
    changed: boolean;
    duplicate: boolean;
    elapsedMs: number;
  }): "pause" | "skip" | "sample";
}
export interface RealtimeSession {
  send(observation: Observation, signal: AbortSignal): Promise<void>;
  events: AsyncIterable<
    { type: "sentence"; text: string } | { type: "proposal"; plan: Plan }
  >;
  close(): Promise<void>;
}
// Adapters live on the server. Provider credentials never enter this contract.
export interface RealtimeAdapter {
  connect(language: Language, signal: AbortSignal): Promise<RealtimeSession>;
}
export type GeminiLiveAdapter = RealtimeAdapter & {
  readonly provider: "gemini-live";
};
export type OpenAIRealtimeAdapter = RealtimeAdapter & {
  readonly provider: "openai-realtime";
};

declare const checked: unique symbol;
export type ApprovedPlan = Readonly<Plan> & { readonly [checked]: true };
export interface AgentStages<Understanding, Receipt> {
  observe(grant: ScreenGrant, signal: AbortSignal): Promise<Observation>;
  understand(
    observation: Observation,
    signal: AbortSignal,
  ): Promise<Understanding>;
  plan(goal: string, state: Understanding, signal: AbortSignal): Promise<Plan>;
  // Only local policy can grant this capability, after any required user review.
  authorize(plan: Plan, signal: AbortSignal): Promise<ApprovedPlan | null>;
  execute(plan: ApprovedPlan, signal: AbortSignal): Promise<Receipt>;
  verify(
    receipt: Receipt,
    observation: Observation,
    signal: AbortSignal,
  ): Promise<"done" | "await-user" | "failed" | "continue">;
}
