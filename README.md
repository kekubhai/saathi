# Saathi

Voice and text assistant for Android, built with an Expo development client and a Go API. A tap starts a single listening session. The phone decides which actions are permitted. Users finish calls, messages, orders and rides in the destination app.

## Run from PowerShell

Start a terminal at the repository root.

```powershell
Set-Location apps/api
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

Use the development build. Expo Go lacks the native module. If an APK is already installed, run `npm.cmd start -- --localhost` and use the development launcher.

**The example server is a mock.** Its transcription always returns “Open YouTube”. To try real local commands, leave Cloud commands off and type “Mummy ko call lagao”, “গুগল ম্যাপস খোলো”, “Uber kholo” or “Kal subah 8 baje dawa ka reminder laga do”. On-device voice needs Android 12+ and an installed recognition service and language pack.

See [setup](docs/setup.md), [architecture](docs/architecture.md), [workflows](docs/workflows.md), [permissions](docs/permissions.md), [privacy](docs/privacy.md), [test report](docs/testing.md) and [progress](PROGRESS.md).
