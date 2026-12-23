import { schema, unsafe, type Language } from "./policy";

// Expo Go and web can preview a proposal, but cannot load the Android executor.
export async function previewRequest(
  text: string,
  language: Language,
  signal: AbortSignal,
) {
  if (!text.trim() || unsafe.test(text))
    throw Error("Leave out private details and codes.");
  const origin = process.env.EXPO_PUBLIC_API_URL;
  if (
    !origin?.startsWith("https://") &&
    !(__DEV__ && origin?.startsWith("http://127.0.0.1:"))
  )
    throw Error("Configure a Saathi API address for this preview.");
  const response = await fetch(origin + "/api/v1/assistant/interpret", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language,
      now: new Date().toISOString(),
      pending: "",
      history: [],
    }),
  });
  if (!response.ok)
    throw Error("Check your Saathi server. Use the APK for private servers.");
  const result = await response.json();
  if (result.mock !== false) throw Error("A live AI provider is required.");
  const p = schema.parse(result.plan);
  return p.tool === "answer"
    ? p.detail
    : [p.tool.replaceAll("_", " "), p.target, p.detail, p.at]
        .filter(Boolean)
        .join(" · ");
}
