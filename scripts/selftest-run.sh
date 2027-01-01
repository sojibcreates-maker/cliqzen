#!/usr/bin/env bash
# Headless self-test: builds the fixture, starts the mock AI/TTS server, runs Electron under xvfb.
# Results: $CZ/selftest-result.json + PNG screenshots + exported files. Usage: bash scripts/selftest-run.sh
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export CZ=${CZ:-/tmp/cz}
cd "$ROOT"
bash scripts/selftest-fixture.sh
# v1.4: the sandbox cannot reach Hugging Face through Electron's net stack (proxy), so pre-seed the English tinyasr
# model when a local copy is available (TINYASR_MODELS=<dir with *.tzf.gz>); Bengali + VAD + tinylid ship in resources/.
if [ -n "${TINYASR_MODELS:-}" ] && [ -f "$TINYASR_MODELS/en-es-it-pt.tzf.gz" ]; then mkdir -p "$CZ/profile/tinyasr"; gunzip -c "$TINYASR_MODELS/en-es-it-pt.tzf.gz" > "$CZ/profile/tinyasr/en-es-it-pt.tzf"; fi
node scripts/selftest-mock.mjs > "$CZ/mock.log" 2>&1 &
MOCK=$!
sleep 0.5
CLIQZEN_SELFTEST="$CZ/run.json" CLIQZEN_USERDATA="$CZ/profile" CLIQZEN_WIN_W=${W:-1600} CLIQZEN_WIN_H=${H:-1000} CLIQZEN_CARTESIA_URL=http://127.0.0.1:8765 \
  xvfb-run -a -s "-screen 0 1920x1200x24" node_modules/.bin/electron . --no-sandbox --use-fake-device-for-media-stream --use-fake-ui-for-media-stream
kill $MOCK 2>/dev/null || true
echo "selftest finished: $CZ/selftest-result.json"
