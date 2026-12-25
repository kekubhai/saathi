# Saathi

**A voice assistant for Android that gets everyday phone tasks done in Hindi, Bengali and English.**

Say "Mummy ko call lagao" or "Kal subah 8 baje dawa ka reminder laga do". Saathi prepares the action, and you stay in control: calls, messages, orders and rides are finished by you in the destination app.

Built with an Expo development client, native Kotlin modules and a Go API. Entry for the Sarvam Year-End Hackathon (25 to 30 December 2026).

**Website:** https://saathi-twobytes.vercel.app · **Download the APK:** [Saathi.apk](https://github.com/kekubhai/saathi/releases/latest/download/Saathi.apk) (Android 7+, newest release)

## Where Sarvam is used

| Sarvam product | What it does in Saathi | Code |
|---|---|---|
| Saaras (`saaras:v4`) speech to text | Turns speech into text in live voice and in the optional Sarvam voice | [providers.go](apps/api/internal/providers/providers.go) |
| Bulbul (`bulbul:v3`) text to speech | Optional voices (Shubh, Ritu) that read AI answers and status messages | [providers.go](apps/api/internal/providers/providers.go), [sarvam.ts](apps/mobile/services/sarvam.ts) |
| Sarvam 105B (`sarvam-105b-conversations`) | Answers questions and proposes one phone action, when `AI_PROVIDER=sarvam` | [sdk.go](apps/api/internal/providers/sdk.go) |

## What it does

- **Talk over any app.** A floating button, with live sessions of up to ten minutes.
- **Indian languages.** Known commands run on the phone in Hindi, Hinglish, Bengali and English.
- **Everyday actions.** Open apps, call, draft WhatsApp messages, set reminders and alarms, open Maps, YouTube and Uber.
- **Safe by design.** AI can only propose an action; the phone validates it against its own policy. Contacts are matched on the phone.

## How it works

```mermaid
flowchart LR
  U[You speak] --> P[Android app]
  P -->|known command| A[Phone action]
  P -->|one spoken turn| G[Go API]
  G --> S[Saaras]
  S -->|transcript| P
  P -->|unmatched request| G
  G --> L[Sarvam 105B]
  L -->|answer or proposed action| P
  G --> B[Bulbul]
  B -->|audio| P
```

## Status

- Automated checks cover the app (Jest, TypeScript), the AI worker (Node), the Go API and the Kotlin module.
- The hosted API answered its health and readiness checks on 25 December 2026.
- The current version has **not yet been tested on a physical phone**. See [testing](docs/testing.md).

## Website and APK builds

- The landing page is plain HTML in [site/public](site/public). Vercel serves it from the `site` folder (project `saathi-app`) and redeploys on every push to `main`.
- To add the demo video, put it at `site/public/media/demo.mp4` (portrait, ideally under 8 MB). The page swaps its animation for the video automatically.
- [GitHub Actions](.github/workflows/android-apk.yml) builds the APK on every pull request and push to `main`. To publish one, create a release on GitHub or push a tag like `apk-v0.2.1`, and the workflow attaches `Saathi.apk` to it. The download link above always points to the newest release.

## Set up and run (PowerShell)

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
- To talk over other apps, tap **Turn on** under "Talk to me in any app" and allow Saathi to display over other apps. A small button stays on top while the phone is unlocked. Tap it to talk, tap again to stop, or hold it to hide it. With **Keep listening** you can keep talking without tapping again. This needs Android 11+, the server and a saved access token.
- Say “Open Play Store and download Subway Surfers”. Saathi opens the store search. If you also turned on **Let Saathi press Install** (an optional Accessibility service), say yes and it presses Install for that free app. Otherwise tap Install yourself.
- Say “Call Rahul” or “Send a WhatsApp message to Rahul saying Reached home”. With Contacts allowed, names are matched on the phone. You always press Call or Send.

Rebuild the Android app after updating the Kotlin module. Expo Go uses a limited keyboard-based preview. The browser previews local commands. Neither tests native voice, the system overlay or the live Android AI flow.

See [setup](docs/setup.md), [architecture](docs/architecture.md), [workflows](docs/workflows.md), [permissions](docs/permissions.md), [privacy](docs/privacy.md), [test report](docs/testing.md) and [progress](PROGRESS.md).
