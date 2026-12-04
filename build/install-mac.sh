#!/usr/bin/env bash
# Builds "SAHIL AI.app" and installs it into /Applications (or ~/Applications).
set -euo pipefail
cd "$(dirname "$0")/.."
npm run icon >/dev/null
npx electron-builder --mac --dir -c.mac.identity=null -c.mac.hardenedRuntime=false
APP="$(find dist -maxdepth 2 -name 'SAHIL AI.app' -type d | head -1)"
codesign --force --deep --sign - "$APP"
DEST=/Applications
[ -w "$DEST" ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
osascript -e 'quit app "SAHIL AI"' 2>/dev/null || true
# Make sure the old copy is really gone, or `open` would just refocus it.
for _ in 1 2 3 4 5; do pgrep -f "SAHIL AI.app/Contents/MacOS/SAHIL AI$" >/dev/null || break; sleep 1; done
pkill -9 -f "SAHIL AI.app/Contents/MacOS/SAHIL AI$" 2>/dev/null || true
pkill -f "SAHILSpeech.app/Contents/MacOS/SAHILSpeech" 2>/dev/null || true
rm -rf "$DEST/SAHIL AI.app"
cp -R "$APP" "$DEST/"
echo "Installed: $DEST/SAHIL AI.app"
sleep 1
open "$DEST/SAHIL AI.app"
