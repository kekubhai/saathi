# Decisions
Use one local Expo module with separate Kotlin files so the accessibility overlay and event stream can share the service lifecycle. Never forward screen text to the JS planner. Use foreground AudioRecord with short PCM WAV clips, explicit tap and automatic cutoff. Use intent handoffs and human review. No accessibility-tool exemption claimed.
Use independent npm and Go lockfiles. Keep personal data in Room. Postgres holds usage only. Use fixed schema proposals, separate local approval and no general Android command interface.

## Voice interaction
components/Stage.tsx is the single voice surface for Android, Expo Go and the browser. The character and wave follow measured loudness from the recognizer (onRmsChanged) or the browser microphone. Expo Go has neither, so there the wave follows arriving words. Partial results show live. Android system recognition is an opt-in fallback, asked once and saved. It may use a network service. Locally spoken commands may open any installed launcher app by label. Cloud plans stay limited to the fixed list. YouTube, web and map searches run without a confirmation because they change nothing. Browser recognition is a separate command preview and never dispatches Android intents.

## Native speech and AI sessions

The current implementation supersedes the earlier WAV upload path on Android. Use native speech in both offline and AI modes. Retain the old speech endpoints for existing clients. Keep one public Go API and invoke the Vercel AI SDK inside a bounded Node worker. Only reviewed plans cross into phone execution. The top-center notch replaces the draggable button. Native overlay access remains optional and separate from AI consent. Screen capture and autonomous loops are deferred. See [architecture](docs/architecture.md).
