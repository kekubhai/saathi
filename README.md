# Saathi

Saathi is an Android voice and text assistant. Start one live conversation, switch apps, and interrupt replies to change the current task. The phone opens routine searches and message drafts directly. You finish sending, calling, installing and booking in the destination app.

## Try live steering

1. Install the signed **preview** APK. If you already have Saathi 0.1.1, install the update over it to keep your settings. Expo Go and the web preview support text proposals only. Leave Play Protect enabled.
2. On a new installation choose **Look around first**. In **Assistant settings**, verify the HTTPS server address, save your private Saathi access token and turn on **AI answers and commands**. Keep provider credentials on the server.
3. For hands-free launches, allow display over other apps and tap **Show voice notch**. Enable notifications. Use **Enable contact matching** to look up people on the phone. Otherwise, you can save individual numbers and aliases in Family.
4. Pick **Voice only**, **One app** or **Full screen** and start the session. Live voice needs Android 11+. The two screen options need Android 14+. Full screen has a separate warning and Android consent prompt. For single-app images, choose one app, return to Saathi once and switch back to the selected app.
5. Try “Message Anirban that the Saathi app is working.” A unique match opens the SMS draft. For WhatsApp, say so. When there are several matches, say the full name or “the second one.” The voice and notch indicate when you need to tap Send. You can keep talking without reopening Saathi.
6. Try “Find Subway Surfers on Google Play.” Interrupt with “No, eFootball instead.” The corrected search opens without another approval. Check the listing and tap Install yourself.
7. “Cancel” drops a pending task. “Stop listening”, the notch, the notification stop action or locking the phone ends the session. A session lasts up to ten minutes, subject to connection and usage limits.

Live mode streams microphone audio across app switches. A recent image can accompany each request when sharing is active. Avoid sensitive screens. See [privacy](docs/privacy.md) and [permissions](docs/permissions.md).

## Build a standalone preview

Configure the server as described in [setup](docs/setup.md#providers-and-quotas). Use OpenAI with a vision-capable model, a long random API_TOKEN, and an HTTPS endpoint that forwards WebSockets. The server and any temporary tunnel need to remain running. From apps/mobile, set the public server origin in the EAS preview environment and run the following command.

```sh
eas build -p android --profile preview
```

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

See [setup](docs/setup.md), [architecture](docs/architecture.md), [workflows](docs/workflows.md), [permissions](docs/permissions.md), [privacy](docs/privacy.md), [test report](docs/testing.md) and [progress](PROGRESS.md).
