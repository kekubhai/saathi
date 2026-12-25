# Local setup and deployment

## Windows 11

Use Node 24, npm, Go 1.25.4 or newer, JDK 17 and Android Studio. Install Android platform 36, build tools 35.0.0 and 36.0.0, platform tools, NDK 27.1.12297006 and CMake 3.22.1. Set JAVA_HOME and ANDROID_HOME and add platform-tools to PATH. On the original build machine, dot-source `android-env.ps1` in the repository root to use the ignored project-local installation. Avoid spaces in new Windows checkouts when possible. The generated apps/mobile/android directory is disposable.

Start the two processes in the [README](../README.md). The server loads apps/api/.env from its working directory. Check with `Invoke-RestMethod http://127.0.0.1:8080/ready`. Health checks are public. A failed readiness check identifies missing credentials or an unapplied migration.

On an Android Studio emulator, use the default http://10.0.2.2:8080 for the API and ws://10.0.2.2:8080 for optional WebSocket clients. On a physical phone use the USB reverse commands in the README or a private HTTPS endpoint. With USB reverse, point the development launcher at http://127.0.0.1:8081. Restart Metro after changing public variables. For LAN testing use a trusted TLS proxy and a unique API token. Never expose the unauthenticated development listener. Cleartext is for local debugging only. Set APP_NAME in apps/mobile/.env before prebuild to rename the application. Use EXPO_PUBLIC_API_URL for the API base without a trailing slash. The mobile client uses HTTP with newline-delimited JSON for streaming. Disable response buffering on this route in your reverse proxy. The WS and debug examples reserve names for future client configuration.

## Build without launching

```powershell
. .\android-env.ps1
Set-Location apps/mobile
npm.cmd ci
npx.cmd expo install --check
npx.cmd expo prebuild -p android --no-install
Set-Location android
.\gradlew.bat :saathi:testDebugUnitTest :app:assembleDebug --max-workers=3 "-PreactNativeArchitectures=arm64-v8a"
```

Use x86_64 instead for an Intel emulator. Install the debug APK with `adb install -r app/build/outputs/apk/debug/app-debug.apk`. It needs Metro. Regenerate after changes to native dependencies, plugins or the app config. The EAS development profile produces an APK. The production profile targets an Android App Bundle. Set a release HTTPS URL, provide signing credentials through the build environment, review the merged manifest and finish device and Play reviews before distribution. No release credentials are checked in.

## Providers and quotas

Install Node 22+ (24 recommended) and Go 1.25.4+. Run the API from `apps/api` so that the worker, schema and dependencies are in scope. Run `npm ci` there, copy `.env.example` to `.env` once and edit that file. Keep all keys and provider URLs on the server. Only the Saathi API address is public to Expo.

On networks that require a proxy, use Node 24.5+ and set `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` as needed in the server environment. Include `localhost,127.0.0.1` in `NO_PROXY` for local model servers and tests.

With the new example, set **one** key and run `go run ./cmd/server`. The default `AI_PROVIDER=auto` detects the following keys. If you use multiple keys, choose the provider explicitly. The selected provider's key takes priority over generic `AI_API_KEY`. Specify `AI_MODEL` to override the defaults below. Restart the server after changes.

| AI_PROVIDER | Environment key | Default AI_MODEL |
|---|---|---|
| openai | OPENAI_API_KEY | gpt-4.1-mini |
| google | GOOGLE_GENERATIVE_AI_API_KEY or GEMINI_API_KEY | gemini-2.5-flash |
| anthropic | ANTHROPIC_API_KEY | claude-haiku-4-5 |
| openrouter | OPENROUTER_API_KEY | openai/gpt-4.1-mini |
| gateway | AI_GATEWAY_API_KEY | openai/gpt-4.1-mini |
| compatible | AI_API_KEY | Required along with AI_BASE_URL |
| sarvam | SARVAM_API_KEY, shared with the Sarvam voice | sarvam-105b-conversations |

Sarvam is only used when `AI_PROVIDER=sarvam` is set, because its key may be present just for speech. It calls [Sarvam Token Factory](https://docs.sarvam.ai/api/token-factory), which also hosts other open models. Set `AI_MODEL` to use one.

Set `AI_VISION=true` only if the chosen model accepts images and users should be able to share their screen (Android 14+). It is off by default and never applies to Sarvam.

For OpenAI-compatible services, use the provider's API root, omitting `/chat/completions`. For example, a local model server accepting a bearer token could use the following settings with its own model ID.

```dotenv
AI_PROVIDER=compatible
AI_BASE_URL=http://127.0.0.1:11434/v1
AI_MODEL=qwen3:8b
AI_API_KEY=local
```

`AI_BASE_URL` overrides the selected provider's destination. Use only a trusted API root that speaks its protocol. HTTPS is required except on loopback. Clear this setting when switching providers. OpenRouter defaults to https://openrouter.ai/api/v1. Model access, regional availability and tool support vary. Use a streaming, tool-capable model or set `AI_STREAM=false` to receive one validated JSON plan and speak the full reply. An arbitrary key alone cannot identify a custom endpoint.

In development, `ENABLE_MOCK_PROVIDERS=auto` uses mocks when no key is detected in auto mode. `true` forces demo mode. `false` starts without AI answers when the key is missing, and AI requests return 503. Other invalid settings still stop startup. There is no automatic fallback on provider errors. For an older .env, replace the forced mock setting, set AI_PROVIDER, and replace zero LLM and budget values. Sarvam is optional. To offer its voices, set `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL` and positive `STT_PER_SECOND` and `TTS_PER_CHARACTER` rates. Each recording, AI request and spoken sentence counts toward the daily request limit.

Enable **AI answers and commands** in the Android app. The setting is available for development builds or builds with an HTTPS `EXPO_PUBLIC_API_URL`. Use the private server token field if the API requires it. Check `/api/v1/config` for mock mode and provider selection. Readiness checks configuration and database connectivity only. Test with a real, non-sensitive question to establish provider access.

The example pricing is illustrative. Set `LLM_PER_TOKEN` in micro-rupees and `DAILY_BUDGET_MICRO_INR` according to the model and expected usage. Each request reserves 4096 tokens, even on failure. Set a provider-side cap, especially for retries and model reasoning. Adjust DAILY_USER_REQUEST_LIMIT per token. Usage resets at UTC midnight and also at process restart when no database is configured.

Set API_TOKEN to a random bearer secret of at least 32 characters per user and optionally list additional distinct secrets in ADDITIONAL_API_TOKENS separated by commas. Enter one user's token in Settings. Use a separate secret store for provider keys. A new user token creates a new usage bucket. This is a small private pilot provisioning model. Add account lifecycle management before broad rollout.

## PostgreSQL and deployment

From the root, set POSTGRES_PASSWORD to a URL-safe local development password. Run `docker compose up -d db`. On a fresh volume Compose applies the migration. Set DATABASE_URL in apps/api/.env to the matching local PostgreSQL connection string on port 5432, user and database saathi. To run the API in Docker, also set API_TOKEN and run `docker compose --profile server up --build`. Do not run two listeners on port 8080.

For an existing Neon database use its TLS connection string in DATABASE_URL and apply `psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/migrations/001_usage.sql -f apps/api/migrations/002_events.sql`. Use a restricted runtime role with SELECT, INSERT and UPDATE on usage_daily, and SELECT, INSERT and DELETE on app_events. Build from apps/api with `docker build -t saathi-api .`. Set APP_ENV=production, HOST=0.0.0.0, PORT=8080, database, credentials, rates and quotas using deployment secrets. Terminate TLS at a trusted reverse proxy, forward WebSocket upgrades, limit upload sizes and disable body and authorization logging. Probe /health and /ready. The production process refuses mock mode, short or absent tokens and missing database configuration.
