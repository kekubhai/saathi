# Saathi voice sessions

## Phase 1 — Text and actions

The React Native client matches known commands locally before consulting an AI provider. The user can enable AI in Settings. The AssistantEngine in `apps/mobile/services/ai.ts` receives text, language, local time, a pending tool name and up to two recent AI exchanges. Closing or stopping the session clears this context. Saved history is a separate opt-in.

The Go server handles bearer tokens, per-user quotas, request limits, cancellations and optional PostgreSQL usage accounting. The Reasoner and Streamer interfaces in `apps/api/internal/providers` isolate generation. SDK starts a short-lived Node worker for each live turn, limited to three concurrent workers per process. Only the selected configuration and request cross a private stdin pipe. No public worker port or extra service is required. This simple isolation adds Node startup time per turn. Measure time to first sentence on a pilot before choosing a warm worker pool.

The worker uses the [Vercel AI SDK](https://ai-sdk.dev/docs) to select a model. Streaming models can produce spoken text or one structured `propose` tool call. The tool has no execute callback. A mixed response, unknown tool or extra field cannot trigger a dispatch. Go validates the completed plan against `plan.json`. Mobile validates it again with Zod and applies local policy. An answer can only display and speak text. An AI action requires user review. Remote accessibility commands and arbitrary package launches are blocked. A launched Android intent or saved reminder cannot be undone by Stop.

### Wire protocol

- POST `/api/v1/assistant/stream` accepts the same request as `/assistant/interpret` with optional history. It emits newline-delimited JSON. Each optional `{"sentence":"..."}` contains only newly completed text, preserving the leading space between sentences. Exactly one final record carries plan, mock flag and usage. A partial reply can be heard before a later failure. An interrupted or mismatched stream never commits a plan.
- The Expo fetch reader splits at newline bytes before decoding UTF-8. Sentence delivery starts speech without delaying the network reader. The native speech promise resolves at utterance completion so later sentences wait. Stop aborts the fetch and playback, discards queued sentences and invalidates late results. The request context kills the server worker on disconnect or deadline. Upstream billing may still occur.
- POST `/api/v1/assistant/interpret`, `chat` and `clarify` retain the single-plan response. The legacy GET WebSocket route still sends thinking and a complete plan. The optional Sarvam speech routes remain available for older clients and are independent of Android's voice pipeline.
- `/health` and `/ready` are public. `/api/v1/config` reports mode and provider name. Live access requires a provider request.

## Phase 2 — Native speech

Android's SpeechRecognizer supplies partial words, microphone levels and final text. On-device recognition is preferred. The user must explicitly allow the system recognizer when an offline language pack is unavailable. The recognizer has silence and hard deadlines and cancels when the activity goes into the background. Android TextToSpeech selects an offline voice, preferring the requested locale. If voice data is missing the text remains visible. Hindi and Hinglish share hi-IN. The other locales are en-IN and bn-IN.

## Phase 3 — Notch

The session store in `apps/mobile/services/session.ts` owns the current task phase, speech state, pending confirmation, live answer, conversation and cancellation boundary. Listening leads to thinking, then review, execution or a reply. Speaking can overlap generation. Idle, cancellation and errors are explicit. Observing is reserved for future use.

The foreground notch sits inside safe-area insets. Its waveform uses recognizer levels. Tap to start and expand the conversation, hold to toggle it, or tap Stop to interrupt. The optional accessibility overlay uses a compact native pill above other apps. It respects system insets, hides in Saathi and on locked screens, and exposes only status outside Saathi. Tapping brings Saathi to the foreground before listening. Hold the external notch for Read aloud, Stop, Minimize or Hide. There is no background microphone service. Existing local accessibility reading is bounded and limited to supported apps.

## Phase 4 — Screen awareness, contracts only

`apps/mobile/services/agent/contracts.ts` describes separate screen consent, observation, sampling and realtime adapter contracts. No adapter is connected. No MediaProjection permissions, frame capture, streaming video or provider sessions have been added. A future Android capture source must obtain per-session system consent, manage the mediaProjection foreground service and visible stop action, and release resources on revocation or cancellation. Apply sensitivity checks locally before any upload. Prefer screen changes and skip duplicate frames. Do not reuse microphone or accessibility consent for screen streaming. The Gemini Live and OpenAI Realtime contracts reserve separate server adapters.

## Phase 5 — Agent, contracts only

The future stages are observe, understand, plan, authorize, execute and verify. Each accepts an abort signal. Only local authorization can issue an approved action. Verification may stop, await the user, fail or request another observation. There is no automatic iteration, screen-driven execution or autonomous transaction in this build.
