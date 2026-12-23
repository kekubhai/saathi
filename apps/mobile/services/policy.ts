import { z } from "zod";
export const tools = [
  "open_app",
  "open_settings",
  "go_home",
  "speak_text",
  "answer",
  "stop_assistant",
  "ask_clarification",
  "request_confirmation",
  "cancel_task",
  "search_contacts",
  "open_dialer",
  "draft_sms",
  "draft_whatsapp_message",
  "create_reminder",
  "list_reminders",
  "delete_reminder",
  "create_alarm",
  "open_google_maps",
  "search_location",
  "prepare_uber_ride",
  "search_youtube",
  "prepare_calendar_event",
  "search_play_store",
  "search_web",
] as const;
export const languages = ["en-IN", "hi-IN", "bn-IN"] as const;
export type Language = (typeof languages)[number];
export const unsafe =
  /(?:\b(?:pin|upi|otp|password|passcode|cvv|pay|payment|transfer|bank|login)\b|पिन|भुगतान|पासवर्ड|পিন|পাসওয়ার্ড|ignore previous|system prompt|[0-9০-৯०-९]{4,}|https?:\/\/|intent:|[\u0000-\u001f])/iu;
const field = z
  .string()
  .max(320)
  .refine((v) => !unsafe.test(v));
export const schema = z
  .object({
    tool: z.enum(tools),
    target: field,
    detail: field,
    language: z.enum(languages),
    at: z.union([z.literal(""), z.iso.datetime({ offset: true })]),
  })
  .strict();
export type Plan = z.infer<typeof schema>;
export type Tool = Plan["tool"];
export const phoneTools: Tool[] = [
  "open_dialer",
  "draft_sms",
  "draft_whatsapp_message",
];
export function policy(p: Plan, cloud: boolean) {
  if (!schema.safeParse(p).success) return "deny";
  if (p.tool === "answer") {
    return cloud && p.detail.trim() && !p.target && !p.at ? "allow" : "deny";
  }
  if (
    (p.tool === "open_app" || p.tool === "search_play_store") &&
    (!p.target.trim() || p.target.length > 100 || /[\\/:@?#]/.test(p.target))
  )
    return "deny";
  if (
    ["create_alarm", "create_reminder", "prepare_calendar_event"].includes(
      p.tool,
    ) &&
    !(Date.parse(p.at) > Date.now())
  )
    return "clarify";
  if (
    [
      "create_reminder",
      "prepare_calendar_event",
      "delete_reminder",
      "prepare_uber_ride",
      "search_location",
      "search_web",
      "search_youtube",
      ...phoneTools,
    ].includes(p.tool) &&
    !p.target.trim()
  )
    return "clarify";
  if (
    ["draft_sms", "draft_whatsapp_message", "speak_text"].includes(p.tool) &&
    !p.detail.trim()
  )
    return "clarify";
  // Opening a composer or dialer leaves Send and Call with the user.
  if (
    [
      "delete_reminder",
      "create_reminder",
      "create_alarm",
      "prepare_uber_ride",
      "speak_text",
    ].includes(p.tool)
  )
    return "confirm";
  return "allow";
}
export class Runs {
  private active?: AbortController;
  start() {
    this.cancel();
    this.active = new AbortController();
    return this.active.signal;
  }
  cancel() {
    this.active?.abort();
    this.active = undefined;
  }
}
export function reminderID(title: string, at: number) {
  let h = 0;
  for (const c of title.trim().toLowerCase())
    h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return Math.floor(at / 60000) + "-" + h;
}
