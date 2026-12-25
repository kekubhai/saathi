# Saathi build log
The project started in an empty Windows workspace. JDK 17, Android 36, CMake 3.22.1 and NDK 27.1.12297006 are installed under ignored .tools on this machine. No provider keys were supplied. The development API runs with explicit mocks. No external deployment or publication.

## Phase 1 · Foundation

Created apps/mobile/app, components, assets, app.config.ts, eas.json, plugins/android.js, package and lock files, apps/api/go.mod, go.sum, cmd/server and both environment examples. Expo 55, React Native 0.83.10 and React 19.2.0. Onboarding and the home, family, memory, reminder and settings views share a typed theme. Tested prebuild, Expo dependency verification, TypeScript and Metro Android export successfully. Visual review and TalkBack are pending. Use APP_NAME and EXPO_PUBLIC_API_URL. See the exact shared commands below.

## Phase 2 · Voice and reasoning

Created internal/providers, plan.json, services/native.ts, services/assistant.ts, services/policy.ts and Kotlin Speech and OfflineVoice. Added foreground WAV recording, Sarvam REST, Gemini and OpenAI structured reasoning, native playback and on-device recognition, text input, conversation and interruption. Go fixtures and mocked mobile tests passed. Live keys and phone required to validate audio, voices and model behavior. Set ENABLE_MOCK_PROVIDERS=true to simulate a fixed transcript. For live mode configure SARVAM_API_KEY, the selected reasoning key, model variables, rates and daily budget in apps/api/.env. Provider audio streaming remains pending.

## Phase 3 · Android actions

Created modules/saathi with Actions, SaathiModule, Gradle configuration, AndroidManifest and Expo registration. Implemented phone picker, draft composer, dialer, Maps, YouTube, Uber, calendar and clock handoffs. Mock dispatch, alias, ambiguity and cancellation tests passed. Destination apps, real address resolution and foreground state need a phone. No geocoding key required by the app. See the shared build command.

## Phase 4 · Accessibility

Added AssistService, res/xml/assist.xml, service disclosure, floating button, stop, quick menu, local screen reading and navigation. Mock bridge test passed. Permission revocation, app-specific layouts, bubble positioning and speech require device testing. Full conversation opens in the foreground activity. No screen upload, OCR, arbitrary taps or blanket accessibility-tool eligibility. No additional environment variables.

## Phase 5 · Local data

Added Memory, Due and MigrationTest. Room stores phone-selected aliases, saved addresses, preferences, opt-in messages and reminders. AlarmManager and WorkManager request inexact notifications. Duplicate prevention tested with mocks. The synthetic migration, notification channel, reboot, snooze and erasure require an Android test target. No cloud personal database or local environment variables required.

## Phase 6 · Reliability

Added server and provider Go tests, React Native tests, contract parity checks, ActionsTest and migrations/001_usage.sql. Go tests and vet passed, including real HTTP handlers with fixture transports, WebSocket flow, quota isolation, validation and cancellation. All 18 Jest tests passed, including multilingual commands, foreground verification and a Stop component test. The Gradle Kotlin unit test passed with zero skips. Docker Compose configuration validation passed. The Docker engine is offline. PostgreSQL usage accounting is unverified. Configure DATABASE_URL for persistence, API_TOKEN for authentication, optionally ADDITIONAL_API_TOKENS. Live and device tests are pending.

## Phase 7 · Delivery

Created README, docs, android-env.ps1, Dockerfile and Compose configuration. Prebuild, TypeScript, Metro bundle export and local server health, readiness and mock interpretation passed. A synthetic WAV returned the fixed mock transcript and expected structured plan. Mock synthesis requested device speech. Initial NDK and module version errors were fixed. Gradle assembled an ARM64 development APK in apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk. Android apksigner verified the v2 signature. The packaged manifest includes the service and reminder receiver. Expo autolinking includes SaathiModule. The APK targets SDK 36 with minimum SDK 24 and requires Metro. The debug variant permits cleartext and declares SYSTEM_ALERT_WINDOW for development tooling. The assistant uses an accessibility overlay. Release manifest verification, device matrix, production signing, privacy review and Play approval are pending. No physical device, emulator, live provider or Neon test has been completed.

## Shared commands for all phases

From the repository root in PowerShell, use separate terminals. Commands assume npm dependencies have been installed with `npm.cmd ci` in apps/mobile.

```powershell
Set-Location apps/api
if (!(Test-Path .env)) { Copy-Item .env.example .env }
go test -count=1 ./...
go vet ./...
go run ./cmd/server
```

```powershell
. .\android-env.ps1
Set-Location apps/mobile
npm.cmd run typecheck
npm.cmd test
npx.cmd expo install --check
npx.cmd expo prebuild -p android --no-install
Set-Location android
.\gradlew.bat :saathi:testDebugUnitTest :app:assembleDebug --max-workers=3 "-PreactNativeArchitectures=arm64-v8a"
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8080 tcp:8080
adb reverse tcp:8081 tcp:8081
Set-Location ..
$env:EXPO_PUBLIC_API_URL='http://127.0.0.1:8080'
npm.cmd start -- --localhost
```

For emulator networking and hosted database configuration see [setup](docs/setup.md). For verification boundaries see [testing](docs/testing.md).

## Voice-first revision · 20 December
Home and Home.web use the shared VoiceOrb, generated assets/orb.png and animated Controls. Type and Actions are optional. First launch can start a voice turn directly. Android offers a user-confirmed system speech fallback after local errors. Browser speech is a preview only.

All 19 Jest tests and TypeScript passed. The standalone onboarding test uses a mocked recognizer. The Expo web export rendered in jsdom and a simulated voice result produced the YouTube proposal. No microphone, physical Android or emulator tests were run. The standalone ARMv7 and ARM64 build passed, signature matched the previous build and the Wi-Fi download matched the file. No cloud credentials were configured.

From the root in PowerShell, run the following for a local test build using the existing prebuild. Use the setup guide for a fresh checkout.
~~~powershell
. .\android-env.ps1
$env:NODE_ENV="production"
$env:EXPO_NO_DOTENV="1"
Set-Location apps/mobile/android
.\gradlew.bat :app:assembleRelease "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a" --max-workers=3
~~~
For local web development run npx.cmd expo start --web --localhost from apps/mobile. Use a browser with speech recognition and grant microphone access after tapping.


## Live voice revision · 22 December
Opening apps: Expo Go now opens WhatsApp and nine other known apps (it only knew YouTube and Maps). The Android build opens any installed app by name. The parser accepts natural phrasing and common Hindi and Bengali spellings. Voice: Listener.kt replaces OfflineVoice.kt and streams loudness and partial words. UI: Stage.tsx replaces VoiceOrb.

All 32 Jest tests and TypeScript passed. Browser screenshots in light and dark used a scripted recognizer and a generated tone. No phone, emulator or real microphone test was run.
## Native voice, streaming AI and the top notch

This entry supersedes the earlier cloud audio and movable button notes.

- **Phase 1 implemented.** The Go API invokes a Vercel AI SDK worker. Provider selection supports OpenAI, Gemini, Anthropic, OpenRouter, Vercel AI Gateway and configurable OpenAI-compatible servers. Completed sentences stream over HTTP. A structured tool proposes one phone action at a time. The phone validates and asks for review. Only the last two AI exchanges are shared as temporary context.
- **Phase 2 implemented.** Native Android speech recognition now handles all mobile voice input. Local commands stay local. Partial words, amplitude, silence handling, cancellation, offline TTS and an ordered queue support speech during generation. The separate Android recognition fallback remains opt-in.
- **Phase 3 implemented.** The notch has live listening feedback, task states, Stop and an expandable conversation. The optional top-center accessibility overlay brings Saathi to the foreground. Screen content and transcripts stay out of the external overlay.
- **Phases 4 and 5 are interfaces only.** No new screen permissions, capture, realtime provider connections or autonomous agent were added.

### Checks on the Linux cloud workspace

43 Jest tests, 12 Go tests, two Node tests and two Kotlin action tests passed. TypeScript, go vet, the API build, Android and web bundle exports, Android prebuild and Expo autolinking passed. The Android API 36 classpath compile covered Actions, VoicePill, AssistService, Listener and Speech. The Go server's demo readiness, config and stream endpoints answered a local smoke test.

The live SDK path was exercised with a loopback provider fixture, including early sentence delivery, structured action proposals, rejected extra fields and disconnect cancellation. OpenAI request formatting used an intercepted fetch. Browser checks used a scripted recognizer and synthetic tone at two phone widths in light and dark modes. The mobile tests mock the native bridge.

**Pending verification.** No real microphone, emulator, physical phone, full Gradle APK build of this revision, Play review or live database integration. Check [device cases](docs/testing.md) and [provider settings](docs/setup.md#providers-and-quotas) before a pilot.

## Keep the voice notch available after closing Saathi

An enabled accessibility service restores the saved notch independently of the app window. Returning Home exposes the overlay. Closing the task resets its status, clears pending voice activation and leaves the notch available. Locking hides the overlay, and unlocking restores it without listening. Force-stop, disabled accessibility or vendor restrictions can prevent restoration.

TypeScript, 43 mobile tests and six Kotlin tests passed, including four new lifecycle tests. The service and lifecycle code compiled against Android API 36. Full APK and device verification remain pending. See the persistent notch checklist in [testing](docs/testing.md).

## Live OpenAI streaming check

The local Go API selected OpenAI with mocks disabled. A short test question reached `gpt-4.1-mini` through the Vercel AI SDK. The stream returned HTTP 200, one correct sentence and matching final text. The test server stopped after the check. Other providers and the Android voice path still need live testing.

The worker now honors server proxy settings on managed networks. A regression test checks that unrelated credentials stay out of its environment. Go tests, go vet and both SDK tests passed.

## Sarvam voice restored and server moved to a container · 23 December

Sarvam is back as an opt-in voice in Settings, off by default. See [privacy](docs/privacy.md) for what it sends. The server now starts without an AI key instead of crashing.

The API runs on Vercel (project saathi-api, Mumbai) at https://saathi-api-two.vercel.app from apps/api/Dockerfile, which includes Node for the AI worker. PORT is 8080. The database is a free Neon PostgreSQL in Singapore. Settings and secrets live in the Vercel project, production only. The daily cap is 100 requests and 50 rupees of estimated use per token.

Checks run: 52 Jest tests, TypeScript, Go tests and vet, five SDK tests, and 10 Kotlin tests including a full compile of the native module. On the live server: health, database, sign-in, and Hindi and Bengali speech in both directions with generated audio. A temporary deployment with a dummy provider confirmed that the AI worker starts in the container.

**Not tested:** any phone, emulator or real microphone.

### Sarvam answers

AI answers now use Sarvam Token Factory with the same key as the voice. OpenRouter, OpenAI, Gemini, Anthropic and custom endpoints still work by changing `AI_PROVIDER`. LLM_PER_TOKEN is 50, above Sarvam's introductory price of 10 to 25 rupees per million tokens. Check it again when that price ends on 31 December 2026.

The final instructions were checked with 28 live requests in English, Hindi and Bengali. 26 gave a valid answer or action and the two private-code requests were refused. First words usually took about one second. Answers can be factually wrong. One called Delhi the largest city in India. Two offered to read the screen, which AI cannot do. Live tests also led to two fixes: long Hindi and Bengali answers now end at a full sentence instead of failing, and an action proposed after speech is dropped.

A release APK (arm64) built from this branch before the server-only AI change contains the server address and no access token. It is signed with the debug key and has not been installed on a phone.

Deploy from apps/api with `npx vercel@latest deploy --prod`. For the APK set EXPO_PUBLIC_API_URL to the address above and clear Metro's cache before the release build. Then save the access token in the app's settings.

## Both versions combined · 24 December

Pull request #4 and the "voice anywhere" branch are now one version. From the pull request: continuous listening, the floating button without Accessibility, optional screen sharing and contact matching. From the branch: Play Store install after a yes, the app list, local commands and Sarvam or any other AI key. Live voice was rewritten to detect speech on the phone and use the existing transcription route, so it needs no OpenAI key. The pull request's EAS account and in-app server address setting were left out.

Opening apps, searches, the dialer and message drafts no longer asks first. Reminders, alarms, calendar, rides and Install still need a yes.

Checks run: 93 Jest tests, TypeScript, 20 Kotlin tests with a full compile of the native module, Go tests and vet, six Node tests, an Android bundle export and a clean prebuild. Run a clean prebuild before the next APK, because an old generated android folder removes the floating button permission.

**Not tested:** any phone. No APK has been built from this version and the live server has not been updated. Each spoken turn, AI request and Sarvam reply counts towards the 100 requests a day, so continuous listening can use it up quickly.

## Activity log (24 December 2026)

Added `POST /api/v1/events`, `GET /api/v1/events`, `POST /api/v1/events/clear` and the `/logs` page, with migration `002_events.sql` applied to the live database. The app sends steps only while "Share activity log" is on. Request logs now include the status code. When AI is off, Saathi says so instead of only refusing. App version 0.3.0 (5). 98 Jest tests, the Go tests and 6 Node tests passed, and the live server saved, hid, returned and cleared test rows. Not yet tested from a phone.
