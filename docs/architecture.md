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

The foreground notch sits inside safe-area insets. Its waveform uses recognizer levels. Tap to start and expand the conversation, hold to toggle it, or tap Stop to interrupt. Outside Saathi, `NotchService` shows a compact native pill with the display-over-other-apps permission. It hides in Saathi and on locked screens and shows only status and short fixed hints. Tapping starts live voice in place. If JavaScript is not running, consent is missing or Android refuses the microphone, it opens Saathi to listen instead. JavaScript timers pause behind another app, so delays use the native `wait`.

## Live voice

`LiveService` is a visible microphone foreground service with a Stop action. It ends after ten minutes, when the screen turns off or when Saathi is closed. It starts only while Saathi is in front or within five seconds of a tap on the pill. `LiveVoice` reads the microphone and `Turns` finds spoken turns on the phone, so silence is never uploaded. Each turn goes as one WAV to `speech/transcribe`, in order. There is no provider key or streaming connection on the phone, and any `AI_PROVIDER` works.

Speaking over Saathi stops its voice. Words that began while it was talking are marked, because they can be its own voice: a marked “yes” never approves anything. When another app plays sound, live voice pauses. It resumes when that sound ends or after a tap on the pill.

`AssistService` is separate and optional. It presses Install in Play Store after a yes, and reads, scrolls or goes back on request.

## Phase 4 — Optional screen sharing

On Android 14+ with a server that sets `AI_VISION=true` and a provider that accepts images, the user can share one app or the whole screen for a live session through Android's own consent screen. One recent JPEG goes with each AI request. Images pause inside Saathi and are never stored. An action proposed with an image always needs a yes. Older servers and Sarvam answers never receive images.

`apps/mobile/services/agent/contracts.ts` describes contracts for later observation and realtime adapters. None is connected. A future Android capture source must obtain per-session system consent, manage the mediaProjection foreground service and visible stop action, and release resources on revocation or cancellation. Apply sensitivity checks locally before any upload. Prefer screen changes and skip duplicate frames. Do not reuse microphone or accessibility consent for screen streaming. The Gemini Live and OpenAI Realtime contracts reserve separate server adapters.

## Phase 5 — Agent, contracts only

The future stages are observe, understand, plan, authorize, execute and verify. Each accepts an abort signal. Only local authorization can issue an approved action. Verification may stop, await the user, fail or request another observation. There is no automatic iteration, screen-driven execution or autonomous transaction in this build.
