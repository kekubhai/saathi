#!/usr/bin/env bash
# Builds the website: the landing page plus the app's browser preview under /demo.
# Run from anywhere: bash site/build.sh. Output goes to site/dist.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$here/dist"
mkdir -p "$here/dist"
cp -R "$here/public/." "$here/dist/"
cd "$here/../apps/mobile"
npm ci --no-audit --no-fund
EXPO_BASE_URL=/demo EXPO_NO_TELEMETRY=1 npx expo export -p web --output-dir "$here/dist/demo"
