# Local setup and deployment

## Windows 11

Use Node 24, npm, Go 1.25.4 or newer, JDK 17 and Android Studio. Install Android platform 36, build tools 35.0.0 and 36.0.0, platform tools, NDK 27.1.12297006 and CMake 3.22.1. Set JAVA_HOME and ANDROID_HOME and add platform-tools to PATH. On the original build machine, dot-source `android-env.ps1` in the repository root to use the ignored project-local installation. Avoid spaces in new Windows checkouts when possible. The generated apps/mobile/android directory is disposable.

Start the two processes in the [README](../README.md). The server loads apps/api/.env from its working directory. Check with `Invoke-RestMethod http://127.0.0.1:8080/ready`. Health checks are public. A failed readiness check identifies missing credentials or an unapplied migration.

On an Android Studio emulator, use the default http://10.0.2.2:8080 for the API and ws://10.0.2.2:8080 for optional WebSocket clients. On a physical phone use the USB reverse commands in the README or a private HTTPS endpoint. With USB reverse, point the development launcher at http://127.0.0.1:8081. Restart Metro after changing public variables. For LAN testing use a trusted TLS proxy and a unique API token. Never expose the unauthenticated development listener. Cleartext is for local debugging only. Set APP_NAME in apps/mobile/.env before prebuild to rename the application. Use EXPO_PUBLIC_API_URL for the API base without a trailing slash. The mobile client currently uses REST. The WS and debug examples reserve names for future client configuration.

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

Leave ENABLE_MOCK_PROVIDERS=true for local testing with no AI charges. To enable live speech and reasoning set it to false, set SARVAM_API_KEY and GEMINI_API_KEY (or DEFAULT_REASONING_PROVIDER=openai and OPENAI_API_KEY) and review the model variables. Configure positive STT_PER_SECOND, TTS_PER_CHARACTER and LLM_PER_TOKEN values in millionths of a rupee using conservative current prices. Set DAILY_BUDGET_MICRO_INR and DAILY_USER_REQUEST_LIMIT per token. A value of 1000000 micro-rupees is ₹1. The expense estimate is approximate. Configure provider-side caps too. Failed requests consume reservations. The server conservatively reserves 4096 tokens per reasoning call and reports actual token counts if supplied. The database-free development meter resets on restart. Daily counters use UTC. Speech upload is a canonical 16 kHz, mono, signed 16-bit WAV up to 30 seconds.

Set API_TOKEN to a random bearer secret of at least 32 characters per user and optionally list additional distinct secrets in ADDITIONAL_API_TOKENS separated by commas. Enter one user's token in Settings. Use a separate secret store for provider keys. A new user token creates a new usage bucket. This is a small private pilot provisioning model. Add account lifecycle management before broad rollout.

## PostgreSQL and deployment

From the root, set POSTGRES_PASSWORD to a URL-safe local development password. Run `docker compose up -d db`. On a fresh volume Compose applies the migration. Set DATABASE_URL in apps/api/.env to the matching local PostgreSQL connection string on port 5432, user and database saathi. To run the API in Docker, also set API_TOKEN and run `docker compose --profile server up --build`. Do not run two listeners on port 8080.

For an existing Neon database use its TLS connection string in DATABASE_URL and apply `psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/migrations/001_usage.sql`. Use a restricted runtime role with SELECT, INSERT and UPDATE on usage_daily. Build from apps/api with `docker build -t saathi-api .`. Set APP_ENV=production, HOST=0.0.0.0, PORT=8080, database, credentials, rates and quotas using deployment secrets. Terminate TLS at a trusted reverse proxy, forward WebSocket upgrades, limit upload sizes and disable body and authorization logging. Probe /health and /ready. The production process refuses mock mode, short or absent tokens and missing database configuration.
