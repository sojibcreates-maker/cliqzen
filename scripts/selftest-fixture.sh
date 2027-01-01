#!/usr/bin/env bash
# Builds the headless self-test fixture in $CZ (default /tmp/cz): a fake MediaRecorder-style (cue-less, live)
# recording with screen/webcam/mic/system tracks + cursor telemetry, a crashed recording for recovery,
# overlay/logo/voice assets, run.json, and an isolated Electron profile (settings.json) pointing at it.
# Needs ffmpeg; whisper.cpp (whisper-cli + ggml-tiny.bin) is optional — set WHISPER_DIR to enable captions.
set -euo pipefail
CZ=${CZ:-/tmp/cz}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
WHISPER_DIR=${WHISPER_DIR:-/tmp/whisper.cpp}
PROFILE=${PROFILE:-$CZ/profile}
rm -rf "$CZ"; mkdir -p "$CZ/rec" "$CZ/save/Recording crashed" "$PROFILE/whisper"
F="ffmpeg -hide_banner -loglevel error -y"
if [ -f "$ROOT/scripts/fixtures/en-speech.wav" ]; then
  # v1.4: real speech (English, then Bangla) so tinyasr captions / transcript steps have words
  $F -i "$ROOT/scripts/fixtures/en-speech.wav" -i "$ROOT/scripts/fixtures/bn-speech.wav" -i "$ROOT/scripts/fixtures/en-speech.wav" -filter_complex "[0:a]aresample=16000[a0];[1:a]aresample=16000[a1];[2:a]aresample=16000[a2];[a0][a1][a2]concat=n=3:v=0:a=1" -ar 16000 -ac 1 "$CZ/voice.wav"
  cp "$ROOT/scripts/fixtures/bn-speech.wav" "$ROOT/scripts/fixtures/en-speech.wav" "$CZ/"
elif [ -f "$WHISPER_DIR/samples/jfk.wav" ]; then cp "$WHISPER_DIR/samples/jfk.wav" "$CZ/voice.wav"; else $F -f lavfi -i "sine=f=220:d=11" -ar 16000 "$CZ/voice.wav"; fi
VOICE="$CZ/voice.wav"

# fake "app" screen: light page, top bar, sidebar, a primary button, text bars, an orange action button
SCREEN="color=c=0xf4f5f8:s=1920x1080:r=30:d=12,
drawbox=x=0:y=0:w=1920:h=70:c=0x1f2340:t=fill,
drawbox=x=0:y=70:w=300:h=1010:c=0xe9ebf3:t=fill,
drawbox=x=40:y=120:w=220:h=26:c=0xc9cde0:t=fill,drawbox=x=40:y=170:w=180:h=26:c=0xc9cde0:t=fill,drawbox=x=40:y=220:w=200:h=26:c=0xc9cde0:t=fill,
drawbox=x=420:y=150:w=900:h=60:c=0x2a2f4f:t=fill,
drawbox=x=420:y=270:w=420:h=110:c=0x5b4bd6:t=fill,
drawbox=x=420:y=420:w=1100:h=34:c=0xd2d5e2:t=fill,drawbox=x=420:y=480:w=900:h=34:c=0xd2d5e2:t=fill,drawbox=x=420:y=540:w=1000:h=34:c=0xd2d5e2:t=fill,
drawbox=x=1440:y=380:w=260:h=90:c=0xff8a3d:t=fill,
drawbox=x=420:y=640:w=1280:h=300:c=0xffffff:t=fill,
drawbox=x=460:y=680:w=600:h=40:c=0x3ddc97:t=fill:enable=gte(t\,6)"
# v1.3: private info on screen for the auto-redaction test (OCR)
FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf
TXT=""
if [ -f "$FONT" ]; then
  TXT=",drawtext=fontfile=$FONT:text='Contact\\: bonna.rahman@example.com':x=470:y=760:fontsize=34:fontcolor=0x1f2340,drawtext=fontfile=$FONT:text='Phone\\: +880 1712-345678':x=470:y=820:fontsize=34:fontcolor=0x1f2340,drawtext=fontfile=$FONT:text='Password\\: hunter2secret':x=470:y=880:fontsize=34:fontcolor=0x1f2340"
fi
$F -f lavfi -i "$(echo $SCREEN | tr -d '\n ')$TXT" -c:v libvpx -deadline realtime -cpu-used 8 -b:v 2M -f webm -live 1 "$CZ/rec/screen.webm"
$F -f lavfi -i "testsrc2=s=640x480:r=30:d=12" -c:v libvpx -deadline realtime -cpu-used 8 -b:v 800k -f webm -live 1 "$CZ/rec/webcam.webm"
$F -i "$VOICE" -af "apad=whole_dur=12,adelay=300|300" -t 12 -c:a libopus -b:a 64k -f webm -live 1 "$CZ/rec/mic.webm"
$F -f lavfi -i "sine=f=330:d=12" -af "volume=0.05" -c:a libopus -b:a 48k -f webm -live 1 "$CZ/rec/system.webm"
# crashed recording (3.3 s, screen + mic, lock + partial telemetry)
$F -f lavfi -i "color=c=0xe9ebf3:s=1280x720:r=30:d=3.3,drawbox=x=200:y=200:w=500:h=120:c=0x5b4bd6:t=fill" -c:v libvpx -deadline realtime -cpu-used 8 -f webm -live 1 "$CZ/save/Recording crashed/screen.webm"
$F -i "$VOICE" -t 3.3 -c:a libopus -f webm -live 1 "$CZ/save/Recording crashed/mic.webm"
echo '{"startedAt":"2026-12-31T13:23:00.000Z","app":"1.2.0"}' > "$CZ/save/Recording crashed/recording.lock"
# v1.3: an Android phone recording as scrcpy writes it (H.264 + Opus in MKV)
$F -f lavfi -i "testsrc2=s=540x1170:r=30:d=4" -f lavfi -i "sine=f=440:d=4" -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a libopus -b:a 64k "$CZ/phone.mkv" || true
# overlay image
$F -f lavfi -i "color=c=0xffc93d:s=640x360,drawbox=x=40:y=40:w=560:h=280:c=0x5b4bd6:t=fill" -frames:v 1 "$CZ/overlay.png"

# v1.3: pre-seed the Google Fonts cache (catalogue + Hind Siliguri) so the fonts test also works offline
mkdir -p "$PROFILE/fonts"
if curl -sf -m 20 https://fonts.google.com/metadata/fonts -o "$CZ/gf-meta.json"; then
  CSS=$(curl -sf -m 20 -A 'Mozilla/5.0 (Windows NT 6.1)' 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;700&display=swap' || true)
  N=0
  for u in $(echo "$CSS" | grep -o 'https://[^)]*\.ttf'); do curl -sf -m 20 "$u" -o "$PROFILE/fonts/Hind_Siliguri-$N.ttf" && N=$((N+1)); done
  node -e '
    const fs = require("fs"), p = process.argv[1], m = process.argv[2];
    const j = JSON.parse(fs.readFileSync(m, "utf8").replace(/^\)\]\}.\s*/, ""));
    const list = (j.familyMetadataList || []).map((f) => ({ family: f.family, category: f.category, subsets: f.subsets || [], popularity: f.popularity || 9999 })).sort((a, b) => a.popularity - b.popularity);
    fs.writeFileSync(p + "/fonts/catalog.json", JSON.stringify(list));
    const files = fs.readdirSync(p + "/fonts").filter((f) => f.endsWith(".ttf")).map((f, i) => ({ weight: i ? 700 : 400, path: p + "/fonts/" + f }));
    if (files.length) fs.writeFileSync(p + "/fonts/installed.json", JSON.stringify([{ family: "Hind Siliguri", files }]));
  ' "$PROFILE" "$CZ/gf-meta.json" || true
fi

node - "$CZ" "$ROOT" "$WHISPER_DIR" "$PROFILE" <<'EOF'
const fs = require('fs'), path = require('path');
const [cz, root, wd, profile] = process.argv.slice(2);
// cursor telemetry: glide between targets at 60 Hz, click on each target
const targets = [[0.5, 0.5, 0], [0.28, 0.29, 1600], [0.29, 0.33, 4800], [0.8, 0.39, 7000], [0.82, 0.4, 9500], [0.6, 0.7, 12000]];
const samples = [], clicks = [];
for (let t = 0; t <= 12000; t += 16) {
  let i = targets.findIndex((p) => p[2] > t); if (i < 0) i = targets.length - 1; if (i === 0) i = 1;
  const [x0, y0, t0] = targets[i - 1], [x1, y1, t1] = targets[i];
  const k = Math.min(1, Math.max(0, (t - t0) / Math.max(1, (t1 - t0) * 0.6)));
  const e = k * k * (3 - 2 * k);
  samples.push({ t, x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e });
}
for (const [x, y, t] of targets.slice(1, 5)) clicks.push({ t: t + 0, x, y, button: 'left' });
const keys = []; for (let t = 9800; t < 11200; t += 120) keys.push(t);
// v1.3 key names (keystroke overlay): a shortcut, then typing "hello" in the orange field, then Enter
const keyEvents = [{ t: 2300, key: 'S', ctrl: true, shift: true }, ...'hello'.split('').map((c, i) => ({ t: 9800 + i * 140, key: c.toUpperCase() })), { t: 10700, key: 'Enter' }, { t: 11300, key: 'K', ctrl: true }];
const tel = { version: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1 }, samples, clicks, markers: [], keys, keyEvents, cursorHidden: true, cursorMapped: true, durationMs: 12000 };
fs.writeFileSync(path.join(cz, 'rec', 'cursor.json'), JSON.stringify(tel));
fs.writeFileSync(path.join(cz, 'save', 'Recording crashed', 'cursor.partial.json'), JSON.stringify({ ...tel, durationMs: 3300, samples: samples.filter((s) => s.t < 3300), clicks: clicks.filter((c) => c.t < 3300) }));
const whisperBin = path.join(wd, 'build', 'bin', 'whisper-cli');
const model = path.join(wd, 'models', 'ggml-tiny.bin');
if (fs.existsSync(model)) fs.copyFileSync(model, path.join(profile, 'whisper', 'ggml-tiny.bin'));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
  saveFolder: path.join(cz, 'save'), language: 'en', theme: process.env.THEME || 'light', uiVersion: 2,
  recent: [
    { path: path.join(cz, 'rec', 'project.cliqzen'), name: 'Northwind revenue demo', updatedAt: new Date(Date.now() - 5 * 60000).toISOString() },
    { path: path.join(cz, 'demo2', 'project.cliqzen'), name: 'Code walkthrough', updatedAt: new Date(Date.now() - 2 * 3600000).toISOString() },
    { path: path.join(cz, 'demo3', 'project.cliqzen'), name: 'Lumen landing teaser', updatedAt: new Date(Date.now() - 26 * 3600000).toISOString() },
    { path: path.join(cz, 'demo4', 'project.cliqzen'), name: 'Sprint 24 review', updatedAt: new Date(Date.now() - 2 * 86400000).toISOString() },
  ],
  whisper: { model: 'tiny', language: 'auto', binUrl: '', customBin: fs.existsSync(whisperBin) ? whisperBin : '' },
}, null, 2));
fs.writeFileSync(path.join(cz, 'run.json'), JSON.stringify({
  recordingFolder: path.join(cz, 'rec'), files: ['screen.webm', 'webcam.webm', 'mic.webm', 'system.webm'],
  assets: { overlay: path.join(cz, 'overlay.png'), logo: path.join(root, 'resources', 'icon.png'), voice: path.join(cz, 'voice.wav') },
  recoveryFolder: path.join(cz, 'save', 'Recording crashed'), liveRecord: process.env.LIVE === '1',
  phoneMkv: path.join(cz, 'phone.mkv'), mockUrl: 'http://127.0.0.1:8765', v13: process.env.V13 !== '0', v14: process.env.V14 !== '0',
}, null, 2));
console.log('fixture ready in', cz);
EOF
