# Saathi

Voice and text assistant for Android, built with an Expo development client and a Go API. A tap starts a single listening session. The phone decides which actions are permitted. Users finish calls, messages, orders and rides in the destination app.

## Run from PowerShell

Start a terminal at the repository root with Node 22+ and Go 1.25.4+. For live AI, set one provider key in `apps/api/.env` after copying the example and restart the API. See [provider configuration](docs/setup.md#providers-and-quotas).

```powershell
Set-Location apps/api
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
go run ./cmd/server
```

Use a second terminal at the root with a connected Android phone and USB debugging enabled.

```powershell
. .\android-env.ps1
Set-Location apps/mobile
npm.cmd ci
$env:EXPO_PUBLIC_API_URL='http://127.0.0.1:8080'
adb reverse tcp:8080 tcp:8080
adb reverse tcp:8081 tcp:8081
npm.cmd run android
```

Use the development build. Expo Go has a limited preview. If an APK is already installed, run `npm.cmd start -- --localhost` and use the development launcher.

## Try it on Android

- Tap the black notch at the top to start a voice turn and expand the conversation. Tap its stop icon to cancel, or tap the lower microphone control to finish dictation. Hold the in-app notch to toggle the conversation.
- In **Assistant settings**, turn on **AI answers and commands** to send unmatched requests as text. Ask “Why is the sky blue?” and then “Explain it more simply.” Replies use Android speech. Without a provider key the example API uses demo mode.
- Known commands like “Mummy ko call lagao”, “গুগল ম্যাপস খোলো” and “Kal subah 8 baje dawa ka reminder laga do” work through the local parser. On-device speech needs Android 12+ with an installed recognition service and language pack. Typing is always available.
- To activate above other apps, read the separate Accessibility disclosure, enable Saathi in Android settings and select **Show voice notch**. The notch stays on the Home screen and above other apps after you swipe Saathi out of Recents, while Android keeps the service connected. Tap to reopen Saathi and speak. Hold for options. It hides while locked. Force-stopping Saathi can interrupt it. Voice use does not require accessibility.

Rebuild the Android app after updating the Kotlin module. Expo Go uses a limited keyboard-based preview. The browser previews local commands. Neither tests native voice, the system overlay or the live Android AI flow.

See [setup](docs/setup.md), [architecture](docs/architecture.md), [workflows](docs/workflows.md), [permissions](docs/permissions.md), [privacy](docs/privacy.md), [test report](docs/testing.md) and [progress](PROGRESS.md).
