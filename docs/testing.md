# Verification and device checklist

Use Go 1.25.4 and the npm lockfile. Run `npm ci`, `npm test`, `go test -count=1 ./...` and `go vet ./...` under apps/api. Run `npm.cmd run typecheck`, `npm.cmd test`, `npx.cmd expo install --check` and `npx.cmd expo export --platform android` under apps/mobile. Use the Gradle commands in [setup](setup.md) and run `.\gradlew.bat :saathi:connectedDebugAndroidTest` with a connected test phone for the Room migration fixture. The fixture creates a synthetic prior schema by removing the preference table from a fresh database.

## Device acceptance cases

All device cases below are pending until run against a real installation. A mock result does not establish that an external app accepted a link. Use disposable test contacts. Leave every send, booking, call and payment unfinished.

| Case | Expected observation | Automated coverage |
|---|---|---|
| 1 Hindi YouTube | यूट्यूब खोलो requests the correct app | Mock dispatch |
| 2 Bengali Maps | গুগল ম্যাপস খোলো requests Maps | Mock dispatch |
| 3 Hinglish reminder | Kal subah 8 baje dawa ka reminder laga do asks for confirmation, persists across reboot | Mock insert |
| 4 Mummy alias | Resolve one selected contact, review number | Mock record |
| 5 WhatsApp | Ask for body, open composer without sending | Mock dispatch |
| 6 Uber | Confirm full address, verify pin and pickup by hand | Mock geocoder |
| 7 Read aloud | Hold the external notch over an allowed screen, verify local voice and refusal on sensitive screens | Mock bridge |
| 8 Cancel | Stop during recognition, AI generation and geocoding. No later intent | Mock cancellation |
| 9 Offline | Device voice with installed pack, typed settings with airplane mode | Mock network failure |
| 10 Missing app | Clear installation guidance | Mock missing status |
| 11 Denied microphone | No recording, text remains usable | Mock permission |
| 12 PIN request | Refuse before reasoning | Local policy |
| 13 Malformed AI output | Reject extra fields, unknown tools and unsafe arguments | Schema tests |
| 14 Duplicate reminder | Repeat title and minute, verify one database row | Mock duplicate, Room fixture pending |
| 15 Ambiguous destination | Present alternatives, require selection then confirmation | Mock geocoder |

Also exercise lock screen, service disconnect, visible mic indicator, interrupted audio, 200% font scale, TalkBack, light and dark mode, denials, notification channel disablement, memory deletion and fresh installation. Test live provider auth, audio, accents, language handling, cost accounting and outage behavior only with explicitly configured credentials. Check the API logs and outbound requests for accidental content. The current run results are in [PROGRESS](../PROGRESS.md).

## Voice sessions and AI worker

Run `npm ci`, `npm test`, `go test -count=1 -v ./...` and `go vet ./...` from apps/api. The worker integration tests require Node and skip when its dependencies are missing. They use a loopback chat provider, including a test that blocks the second sentence until the first reaches the HTTP reader. Cancellation must disconnect the fixture. SDK adapter tests intercept fetch. None use live AI credentials.

In apps/mobile run `npm ci`, `npm run typecheck`, `npm test` and `npx expo export --platform android --platform web`. The TypeScript tests use mock native modules. Expo export checks the bundles only. Rebuild the native APK from a fresh prebuild before device testing.

### Pending Android checks

1. Test a cutout phone and a small display at large font sizes. Verify one centered notch, safe top inset, tap, hold, Stop and reduced motion. Check TalkBack and sensitive system dialogs.
2. Test no accessibility permission, grant, revoke, locked device and screen rotation. Tapping above another app must bring Saathi forward before listening. The external overlay must never show transcripts.
3. Exercise all three language settings, Hinglish, missing voices, microphone denial, silence, manual finish and backgrounding. Confirm the system recognizer asks before network-capable use.
4. With a configured provider, ask two related questions. Check first-sentence latency and exact playback order. Stop mid-answer and confirm queued speech and context are discarded. Inspect requests for text only.
5. Request an action outside the local grammar. Check review and cancellation, then explicit confirmation with disposable data. Keep calls, messages, bookings and purchases unfinished.

### Persistent notch acceptance on Android

Enable the accessibility service and Show voice notch. Press Home, open another app and swipe Saathi out of Recents during a voice turn. Check that only one idle notch remains and audio stops. Tap it once and verify that the app opens and requests a single foreground turn. Lock and unlock without tapping. The notch should disappear and return without activating voice. Repeat after a service reconnect, then hide the notch and confirm it stays hidden through a reconnect. Check force-stop separately. Android may suspend the service until Saathi is reopened or the service is re-enabled.
