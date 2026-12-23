# Saathi voice sessions

## Phase 1 — Text and actions

The React Native client matches known commands locally before consulting an AI provider. The user can enable AI in Settings. The AssistantEngine in `apps/mobile/services/ai.ts` receives text, language, local time, a pending tool name and up to two recent AI exchanges. Closing or stopping the session clears this context. Saved history is a separate opt-in.

The Go server handles bearer tokens, per-user quotas, request limits, cancellations and optional PostgreSQL usage accounting. The Reasoner and Streamer interfaces in `apps/api/internal/providers` isolate generation. SDK starts a short-lived Node worker for each live turn, limited to three concurrent workers per process. Only the selected configuration and request cross a private stdin pipe. No public worker port or extra service is required. This simple isolation adds Node startup time per turn. Measure time to first sentence on a pilot before choosing a warm worker pool.

The worker uses the [Vercel AI SDK](https://ai-sdk.dev/docs) to select a model. Streaming models can produce spoken text or one structured `propose` tool call. The tool has no execute callback. A mixed response, unknown tool or extra field cannot trigger a dispatch. Go validates the completed plan against `plan.json`. Mobile validates it again with Zod and applies local policy. An answer can only display and speak text. An AI action requires user review. Remote accessibility commands and arbitrary package launches are blocked. A launched Android intent or saved reminder cannot be undone by Stop.

### Wire protocol

- POST `/api/v1/assistant/stream` accepts the same request as `/assistant/interpret` with optional history. It emits newline-delimited JSON. Each optional `{"sentence":"..."}` contains only newly completed text, preserving the leading space between sentences. Exactly one final record carries plan, mock flag and usage. A partial reply can be heard before a later failure. An interrupted or mismatched stream never commits a plan.
- The Expo fetch reader splits at newline bytes before decoding UTF-8. Sentence delivery starts speech without delaying the network reader. The native speech promise resolves at utterance completion so later sentences wait. Stop aborts the fetch and playback, discards queued sentences and invalidates late results. The request context kills the server worker on disconnect or deadline. Upstream billing may still occur.
- POST `/api/v1/assistant/interpret`, `chat` and `clarify` retain the single-plan response. The legacy GET WebSocket route still sends thinking and a complete plan. POST `/api/v1/speech/transcribe` takes one WAV turn and an optional `language` query, and `/speech/synthesize` returns a WAV. Both serve the optional Sarvam voice and answer 503 without a key and rates.
- `/health` and `/ready` are public. `/api/v1/config` reports mode, provider name (empty when no AI key is set) and whether Sarvam is configured. Live access requires a provider request.

## Phase 2 — Native speech

Android's SpeechRecognizer supplies partial words, microphone levels and final text. On-device recognition is preferred. The user must explicitly allow the system recognizer when an offline language pack is unavailable. The recognizer has silence and hard deadlines and cancels when the activity goes into the background. Android TextToSpeech selects an offline voice, preferring the requested locale. If voice data is missing the text remains visible. Hindi and Hinglish share hi-IN. The other locales are en-IN and bn-IN.

Sarvam is an opt-in alternative (`apps/mobile/services/sarvam.ts`). Recorder.kt captures one turn in memory and ends on silence. The app names the chosen language for Hindi and Bengali because short Bengali phrases can be detected as Hindi. The transcript then follows the same path as Android's. Only text marked shareable uses the Sarvam voice. Streamed sentences fetch their audio early and play in order. A failed clip falls back to the phone voice.

## Phase 3 — Notch

The session store in `apps/mobile/services/session.ts` owns the current task phase, speech state, pending confirmation, live answer, conversation and cancellation boundary. Listening leads to thinking, then review, execution or a reply. Speaking can overlap generation. Idle, cancellation and errors are explicit. Observing is reserved for future use.

The foreground notch sits inside safe-area insets. Its waveform uses recognizer levels. Tap to start and expand the conversation, hold to toggle it, or tap Stop to interrupt. The optional accessibility overlay uses a compact native pill above other apps. It respects system insets, hides in Saathi and on locked screens, and exposes only status outside Saathi. Tapping starts one turn over the current app and takes transient audio focus so other media pauses. If Saathi was closed, lacks microphone permission or Android refuses the microphone, it opens Saathi to listen instead. Choices such as picking a number also open Saathi. JavaScript timers pause behind another app, so delays use the native `wait`. Hold the external notch for Read aloud, Open Saathi, Stop, Minimize or Hide. There is no background microphone service. Existing local accessibility reading is bounded and limited to supported apps.

## Phase 4 — Screen awareness, contracts only

`apps/mobile/services/agent/contracts.ts` describes separate screen consent, observation, sampling and realtime adapter contracts. No adapter is connected. No MediaProjection permissions, frame capture, streaming video or provider sessions have been added. A future Android capture source must obtain per-session system consent, manage the mediaProjection foreground service and visible stop action, and release resources on revocation or cancellation. Apply sensitivity checks locally before any upload. Prefer screen changes and skip duplicate frames. Do not reuse microphone or accessibility consent for screen streaming. The Gemini Live and OpenAI Realtime contracts reserve separate server adapters.

## Phase 5 — Agent, contracts only

The future stages are observe, understand, plan, authorize, execute and verify. Each accepts an abort signal. Only local authorization can issue an approved action. Verification may stop, await the user, fail or request another observation. There is no automatic iteration, screen-driven execution or autonomous transaction in this build.
