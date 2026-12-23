# Saathi voice sessions

## Phase 1 — Text and actions

The React Native client uses a model for commands and questions. It handles consent, cancellation and pending form fields locally. The user can enable AI in Settings. The AssistantEngine in `apps/mobile/services/ai.ts` receives text, language, local time, a pending tool name, the current task, up to two recent AI exchanges and an optional image from the selected capture mode. Closing or stopping the session clears this context. Saved history is a separate opt-in.

The Go server handles bearer tokens, per-user quotas, request limits, cancellations and optional PostgreSQL usage accounting. The Reasoner and Streamer interfaces in `apps/api/internal/providers` isolate generation. The SDK allows three concurrent one-shot Node workers. One additional worker can stay warm for a live session, accepting a single request at a time. Only the selected configuration and request cross a private stdin pipe. No public worker port or extra service is required. On cancellation the affected worker is discarded. The server releases the warm slot when the voice socket closes.

The worker uses the [Vercel AI SDK](https://ai-sdk.dev/docs) to select a model. Streaming models can produce spoken text or one structured `propose` tool call. The tool has no execute callback. A mixed response, unknown tool or extra field cannot trigger a dispatch. Go validates the completed plan against `plan.json`. Mobile validates it again with Zod and applies local policy. An answer can only display and speak text. Routine opens, searches and drafts dispatch directly. Reminders, alarms, ride preparation and reading proposed text aloud require review. Remote accessibility commands and arbitrary package launches are blocked. A launched Android intent or saved reminder cannot be undone by Stop.

### Wire protocol

- POST `/api/v1/assistant/stream` accepts the same request as `/assistant/interpret` with optional history and task context. Only a strong-token default OpenAI server can receive a JPEG. Frames are limited to 256 KiB with each dimension at most 1024 pixels. It emits newline-delimited JSON. Each optional `{"sentence":"..."}` contains only newly completed text, preserving the leading space between sentences. Exactly one final record carries plan, mock flag and usage. A partial reply can be heard before a later failure. An interrupted or mismatched stream never commits a plan.
- The Expo fetch reader splits at newline bytes before decoding UTF-8. Sentence delivery starts speech without delaying the network reader. The native speech promise resolves at utterance completion so later sentences wait. Stop aborts the fetch and playback, discards queued sentences and invalidates late results. The request context kills the server worker on disconnect or deadline. Upstream billing may still occur.
- POST `/api/v1/assistant/interpret`, `chat` and `clarify` retain the single-plan response. The legacy GET WebSocket route still sends thinking and a complete plan. The optional Sarvam speech routes remain available for older clients and are independent of Android's voice pipeline.
- `/health` and `/ready` are public. `/api/v1/config` reports mode and provider name. Live access requires a provider request.

## Phase 2 — Native speech

Android's SpeechRecognizer supplies partial words, microphone levels and final text. On-device recognition is preferred. The user must explicitly allow the system recognizer when an offline language pack is unavailable. The recognizer has silence and hard deadlines and cancels when the activity goes into the background. Android TextToSpeech selects an offline voice, preferring the requested locale. If voice data is missing the text remains visible. Hindi and Hinglish share hi-IN. The other locales are en-IN and bn-IN.

## Phase 3 — Notch

The session store in `apps/mobile/services/session.ts` owns the current task phase, speech state, pending confirmation, live answer, conversation and cancellation boundary. Listening leads to thinking, then review, execution or a reply. Speaking can overlap generation. Idle, cancellation and errors are explicit. Observing is reserved for future use.

The in-app notch shows recognizer levels. A separate optional TYPE_APPLICATION_OVERLAY displays status without transcripts. Its foreground service has a stop notification. Outside a live session a tap opens Saathi to start speaking. During a handoff, a local cue such as “Tap Send” appears for up to 18 seconds. New speech clears it. No recipient, message body or model-supplied text is rendered in the overlay. During live sharing a tap ends capture. Holding hides it. Locking the device hides the overlay.

## Live steering

A user starts a microphone foreground service while Saathi is visible. Voice-only sessions never request MediaProjection. The other modes require per-session Android consent. In one-app mode Saathi waits for captured-content visibility loss while Saathi is foregrounded before accepting a visible share. If the check never succeeds voice continues without images. In full-screen mode the user accepts a separate warning before the system prompt.

An ImageReader samples the latest visible frame in memory with a 768-pixel long edge. The app can attach a JPEG to a completed request. Images pause while Saathi is foregrounded or the shared app is hidden. The voice socket remains open. Temporary failures allow three bounded reconnects within the original ten-minute deadline. No buffered audio is replayed. Locking, projection revocation, tapping Stop or a terminal error ends the session.

The authenticated GET /api/v1/voice/live upgrade accepts 24 kHz mono PCM16 in bounded binary messages. The API converts audio into OpenAI transcription events. The phone cannot change provider settings or submit arbitrary provider events. Speech detection interrupts playback before the final transcript. Older and duplicate item IDs are discarded. The phone cancels pending requests and keeps relevant task context for corrections.

A model proposes the spoken recipient name. The device checks saved aliases, then uses Android’s [phone contacts provider](https://developer.android.com/reference/android/provider/ContactsContract.CommonDataKinds.Phone) with optional read access. Whole name components are matched locally and duplicate numbers are collapsed. The app asks for the full name when there are too many results to enumerate. With two to six choices, the user can select a name, ordinal or on-screen button locally. The app opens a composer or dialer and supplies a next-step cue. If overlay permission is missing during a background launch, the live notification offers a one-use Open request action. There are no automatic clicks, sends, calls or installs.

See [Android MediaProjection](https://developer.android.com/media/grow/media-projection), [foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types) and [OpenAI realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription/).
