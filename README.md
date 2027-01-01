<p align="center"><img src="docs/icon.png" width="128" alt="Cliqzen icon"></p>

# Cliqzen

Windows 10/11 screen recorder with an auto-zoom demo-video editor. Built from scratch by Bonna (with Hark).

**Highlights (v1.4.0):** floating recorder bar (Ctrl+Shift+R), auto-zoom on clicks, 37 cursor designs, 49 backgrounds, 12 style presets, TikTok/Reels/Shorts 9:16 convert, offline Bangla captions (tinyasr) with transcript-based editing, AI co-editor and dubbing (your own keys), 39 effects, 51 templates + 15 transitions, OCR auto-redaction, screenshot + annotate tool, Android recording via scrcpy, export presets.

UI in English with a বাংলা toggle. Light "Warm Studio" theme plus a dark "Warm charcoal" variant.

## Build
```
npm install
npm test
npm run build
npx electron-builder --win --x64
node scripts/package-win.mjs
```
Large binaries are not committed: put the scrcpy Windows release in `resources/scrcpy/` and the tinyasr library + Bangla model in `resources/tinyasr/` (see NOTES.md). Full engineering notes: [NOTES.md](NOTES.md).

## Third-party
tinyasr (Apache-2.0; models trained on YODAS, CC BY 3.0), scrcpy (Apache-2.0), tesseract.js (Apache-2.0), Electron (MIT), Lucide-style icons (ISC), Inter / Noto Sans Bengali / JetBrains Mono (OFL).
