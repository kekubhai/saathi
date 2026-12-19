# Verification and device checklist

Use Go 1.25.4 and the npm lockfile. Run `go test -count=1 ./...` and `go vet ./...` under apps/api. Run `npm.cmd run typecheck`, `npm.cmd test`, `npx.cmd expo install --check` and `npx.cmd expo export --platform android` under apps/mobile. Use the Gradle commands in [setup](setup.md) and run `.\gradlew.bat :saathi:connectedDebugAndroidTest` with a connected test phone for the Room migration fixture. The fixture creates a synthetic prior schema by removing the preference table from a fresh database.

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
| 7 Read aloud | Hold bubble over an allowed screen, verify local voice and refusal on sensitive screens | Mock bridge |
| 8 Cancel | Stop during transcription and geocoding. No later intent | Mock cancellation |
| 9 Offline | Device voice with installed pack, typed settings with airplane mode | Mock network failure |
| 10 Missing app | Clear installation guidance | Mock missing status |
| 11 Denied microphone | No recording, text remains usable | Mock permission |
| 12 PIN request | Refuse before reasoning | Local policy |
| 13 Malformed AI output | Reject extra fields, unknown tools and unsafe arguments | Schema tests |
| 14 Duplicate reminder | Repeat title and minute, verify one database row | Mock duplicate, Room fixture pending |
| 15 Ambiguous destination | Present alternatives, require selection then confirmation | Mock geocoder |

Also exercise lock screen, service disconnect, visible mic indicator, interrupted audio, 200% font scale, TalkBack, light and dark mode, denials, notification channel disablement, memory deletion and fresh installation. Test live provider auth, audio, accents, language handling, cost accounting and outage behavior only with explicitly configured credentials. Check the API logs and outbound requests for accidental content. The current run results are in [PROGRESS](../PROGRESS.md).
