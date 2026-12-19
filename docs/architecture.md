# Architecture

Expo Router mounts a single app shell. Zustand owns transient turns, confirmations and the local memory snapshot. TanStack Query caches the API mode. The typed service layer accepts manual or microphone requests, matches deterministic commands, then uses a strict Zod proposal and local policy. Each new run aborts the previous network signal. After asynchronous steps, stale runs cannot dispatch new intents. A dispatched Android intent cannot be recalled.

One autolinked Kotlin Expo module owns activity results, Room, audio, alarms and the accessibility service. The system contact picker grants access to one row. The floating button belongs to the accessibility service. It brings the visible activity forward for conversation and recording. A long press exposes local actions. Reading walks a bounded tree, refuses sensitive or incomplete screens and never passes nodes to JS.

Chi exposes /health and /ready. All other paths are under /api/v1. POST speech/transcribe accepts WAV bytes. POST speech/synthesize accepts text, language, speaker and pace. POST assistant/interpret, assistant/chat and assistant/clarify accept text, language, now and pending. The three share a stateless planner. WS assistant/stream accepts one command and emits thinking then a complete proposal. POST tasks/result accepts a status only. GET config and providers/status return configured mode. Actual service availability requires provider calls.

The API validates fixed JSON shapes, bounds payloads, times out requests, retries explicit 429 responses twice with backoff, logs route patterns and server-generated request IDs and retains usage totals in PostgreSQL when configured. Providers see no address book or screen. API keys remain on the server.

## Integration references

The REST adapters follow [Sarvam STT](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) and [Sarvam TTS](https://docs.sarvam.ai/api-reference/text-to-speech/convert). Use Saaras v4 with automatic language detection and Bulbul v3 with Shubh or Ritu. Changing voice families may require a different speaker list. See [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output), [Gemini model](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) and [OpenAI structured output](https://developers.openai.com/api/docs/guides/structured-outputs). The API waits for the entire JSON proposal before validation. This build uses bounded utterances and whole WAV responses. It does not stream partial speech to providers.
