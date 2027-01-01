# Cliqzen 1.6.0 — engineering notes

Windows 10/11 x64 screen recorder + auto-zoom demo editor. Written from scratch (Recordly was only read for
product ideas; no code, assets, cursors, wallpapers or text copied). Owner: Bonna. UI English with a বাংলা toggle.

## v1.6.0 (2027-01-01) — top-5 features (Bonna: "সেরা ৫টা feature বানাও")
- **Chapters + title/summary**: Chapters panel "Generate chapters & title" works with no API key — local heuristic (`src/core/chapters.ts`: pause/sentence-boundary topic splits ~45–90 s, <10 s sections merged, Bangla-safe titles from first meaningful words, title/summary from first sentences) producing editable title, summary and a YouTube-ready description with program-time chapter list + Copy buttons; "Apply chapters" writes `edit.chapters`. With an AI key configured it asks the model first (tolerant JSON parse/clamp) and falls back to local on any failure.
- **Mistake/retake marker**: global hotkey Ctrl+Shift+M (Settings-configurable) or the bar's ✕ button while recording marks `telemetry.mistakes` (bar/HUD flash "Mistake marked"); seeded into `edit.mistakes` on project open (only when absent, so cut marks stay cut). Red ✕ markers on the timeline; transcript panel "Cut marked mistakes (N)" removes each mark's range (previous caption pause if found, else mark−5 s, to mark+0.3 s; merged/clamped, `src/core/mistakes.ts`) in one click, undoable.
- **Per-word caption editing**: transcript panel — select one word, "Edit word" button or E/F2, inline input (Enter save / Esc cancel). Timing kept, `caption.text` rebuilt, sentence punctuation (incl. দাঁড়ি) carried over, empty text deletes the word (undo restores). `src/core/transcript.ts` `editCaptionWord`.
- **Pitch-preserving speed**: export audio uses WSOLA time-stretch (`src/core/wsola.ts`, Hann, mono-mix similarity search, same offsets per channel) for segments with speed ≠ 1 instead of playbackRate; source margin + trim at window edges, playbackRate fallback on failure, speed 1 path unchanged. Preview still uses playbackRate; voiceover rate unchanged.
- **Multi-clip import**: "Add clip" (toolbar / Media bin) appends an external video after the main clip (`edit.clips`, `Segment.clip`; append-only sequence). Preview plays it with its own audio; export renders its frames + audio in sequence (own volume, WSOLA on speed), trim/split/speed/delete work per segment. Limits: imported footage gets look/background/brand/overlays but no zoom/cursor/captions/annotations/webcam (main-recording source-time items don't leak); chapters/captions/transcript stay main-clip based; clips are referenced by absolute path, not copied into the project folder.
- Tests: 5 new v16 test files (chapters, mistakes, word edit, WSOLA pitch/length, clips).

## v1.5.1 (2027-01-01) — bar-only launch, bar redesign, bug fixes
- Bonna tested v1.5.0 on his laptop: everything worked; bar+UI opening together and the bar design were disliked. Launch now shows only the floating bar (UI opens from bar/tray; closing UI hides to tray, Quit via tray; if tray creation fails the UI shows and closes normally). Bar redesigned "A": light minimal pill, indigo Record pill, borderless round icon buttons.
- Audit fixes: quit-during-recording guard dialog; stop during countdown cancels cleanly; rec:abort cleanup (no fake crash recovery, regionRef cleared); autosave generation race; remux .bak swap; export/remux fd close in finally; bar mic meter only while recording; updater awaits installer spawn (no quit on failure, double-install guard); settings atomic write + corrupt backup; rec:begin rejects while recording.

## v1.5.0 (2027-01-01) — in-built updater + MIT license
- Updater: `src/core/update.ts` (pure: version compare, GitHub latest-release parsing, installer-asset pick — only `Cliqzen-Setup-<version>.exe` from this repo's Releases) + `electron/update.ts` (api.github.com latest release → download to temp → size + SHA-256 digest check when GitHub reports one → spawn installer `/S` → app quits; NSIS `.onInstSuccess` relaunches Cliqzen after a silent install). Launch check after 8 s when `settings.autoUpdate` (default on); banner in App, manual check/update/release-notes in Settings → About. Nothing downloads without pressing Update. Portable-zip users get the installer, which installs per-user and keeps userData/projects.
- License: MIT (`LICENSE`, name/logo excluded), package.json `license: MIT`, installer shows the license page. `.gitignore` restored to the source tree.

## UI: "Warm Studio" (v1.2.0, 2026-12-31)
Bonna picked design B from `../ui-demo/B` (mockups + HTML/CSS). Implemented in the real app:
- `src/renderer/styles.css` — whole design system as CSS variables. Light cream theme on `:root` (default);
  dark variant "Warm charcoal" on `body.dark` (toggled from Settings → Appearance; `settings.theme`). Old installs
  are moved to light once (`uiVersion: 2` migration in `electron/settings.ts`).
- Fonts bundled offline in `src/renderer/fonts/` (Inter, Noto Sans Bengali, JetBrains Mono, woff2) via @font-face;
  `main.tsx` preloads them so canvas captions/title cards/annotations can use Noto Sans Bengali (compositor font
  stacks now list it right after the chosen font).
- `src/renderer/icons.tsx` — inline Lucide-style stroke icons (ISC), same set as the mockups; no emoji in chrome.
- `src/renderer/ui.tsx` — Sidebar (nav + pinned/recent projects + context tip card + user row; collapses to an icon
  rail in the Editor), `fmtAccel`, `relTime`, `usePinned` (pins in localStorage `cliqzen.pinned`), range-fill sync.
- Title bar 44 px in sidebar colour; native Windows 11 caption buttons via `titleBarOverlay` (colours per theme in
  `THEME_OVERLAY`, main.ts). The Editor portals its crumb (Projects › name · Saved chip) and Undo/Redo/Save/Export
  into title-bar slots.
- Home: greeting + search (Ctrl K) + sort (last edited / name / oldest) + grid/list toggle, yellow→orange hero with
  modes (Full screen / Window / Screen + webcam) and Start recording, quick actions (Open Ctrl O, Import, Teleprompter,
  Draw), recovery banner, project cards with ⋮ menu (Open, Pin, Show in folder, Remove), "New recording / drop a
  video here" card (drag-and-drop uses `api.pathForFile` → webUtils).
- Recorder: Step 1 source grid (Screens/Windows tabs), Step 2 card (mic select + live 18-bar level meter, system
  audio, webcam + preview, countdown, schedule Timer/At time/On window, Arm, Teleprompter/Draw, big Start button).
- Editor: dotted stage, floating tool bar with tooltips (new: `Z` = add zoom), stage chips (live zoom ×, aspect ·
  resolution), transport (to start / play / to end, preview speed 0.5×/1×/2× — preview only, export unaffected,
  full-screen preview), pill-tab inspector with icons, full-width timeline: track icons/colours, minor ticks, chapter
  chips on the ruler, thumbnail film-strip clips, "Auto/Manual n× · follow cursor" zoom blocks, notes lane that grows
  for overlapping notes, media lane with overlays + voiceovers + background music, captions lane, audio waveform lane
  (speech envelope mapped through cuts/speed), playhead time badge, timeline zoom slider, "Zoom block selected" chip.
- Restyled too: Settings (cards with icon headers, theme cards), Export dialog (preset cards, summary chips, done
  card), recovery banner, toasts, busy overlay, HUD bar, draw-overlay toolbar, teleprompter bar, camera bubble.
- Not done from the mockup: bell/notifications button (no feature behind it), aspect filter (All/16:9/9:16) on Home
  (projects list has no aspect info), duration chip on project cards, magnet/snap button, Windows list shown under
  Screens at the same time (kept the tab switch).

## v1.3.0 (2026-12-31) — 20 features
All written from scratch (Recordly AGPL: ideas only). New pure modules in `src/core/` (unit tested in
`__tests__/v13.test.ts`, total **75 vitest tests**): `transcript` (word list ↔ cuts), `aiedit` (local rules + AI JSON
plan → validated ops, undo), `camlayout` (layouts, eased transitions, cursor-avoid corner), `effects` (spotlight,
tilt, cursor-path edits, keystroke chips), `kinetic` (pop/bounce/tiktok/karaoke/typewriter states, Bangla-safe
grapheme splitting), `templates` (lower thirds, callouts, title cards, transitions), `chroma` (YUV distance key +
spill), `exportPresets` (platform presets, size-target bitrate + correction pass), `stitch` (scrolling screenshot
overlap search), `winmap` (window rect → cursor mapping), `redact` (OCR word → PII matchers, tracked boxes), `dub`
(translate → TTS per caption, timing fit), `guide` (steps from clicks/chapters → HTML/MD/PDF), `share` (Worker
script + share URL), `retake` (take list → segment replace).
Renderer: `render/fx.ts` (spotlight, tilt, kinetic, keys, device frames), `render/templates.ts`, `editor/Panels13.tsx`
+ `editor/tools13.ts` (Transcript, AI co-editor, Redact, Dub, Guide, Layouts, Effects, Templates, Device frame,
Fonts panels), `views/Shot.tsx` (screenshot + annotate, `#shot` route), `views/Recorder13.tsx` (phone + takes),
`recording/retake.ts` (packet-copy stitch via mediabunny), `L.ts` (inline EN/বাংলা strings), `selftest13.ts`.
Electron: `scrcpy.ts` (bundled scrcpy 5.2 win64 + adb in `resources/scrcpy`, Apache-2.0, records .mkv),
`screenshot.ts` (Ctrl+Shift+S global hotkey, region overlay window, window/full via desktopCapturer, scrolling via
PowerShell SendKeys PageDown — Windows only), `winrect.ts` (PowerShell GetWindowRect/DWM bounds — Windows only),
`fonts.ts` (Google Fonts css2 → TTF cached in userData/fonts, served to the renderer as FontFace), `cloudflare.ts`
(user's own API token + account id → R2 bucket + KV namespace + Worker with password + view counter).
OCR: `tesseract.js` 7 (Apache-2.0) with worker/core/eng+ben traineddata bundled offline in `public/tesseract/`.
Keystroke overlay: `telemetry.ts` records key *names* only when the user turns on "Show keystrokes" (off by default;
password-field heuristics not possible system-wide, so it stays opt-in).
Self-test: `bash scripts/selftest-run.sh` (fixture with fake email/phone/password text + phone.mkv, mock AI/Cartesia
server `scripts/selftest-mock.mjs`, then all v1.0–v1.3 steps; writes `/tmp/cz/selftest-result.json` + PNGs).

## v1.4.0 (2027-01-01) — 9 requests (TikTok convert, backgrounds, styles, floating bar, record→editor, inspector, tinyasr, effects/templates, cursors)
All original code/art (no Recordly code, no copied wallpapers / cursor packs). New pure modules in `src/core/` (tests in
`__tests__/v14.test.ts`, total **91 vitest tests**): `vertical` (convert/revert, follow crop, split boxes, cover crop),
`safezones` (TikTok/Reels/Shorts UI zones, safe caption band), `styles` (12 one-click presets), `backgrounds` (49 procedural
backgrounds in 9 categories incl. 6 animated, deterministic PRNG/mesh points, custom gradient CSS), `cursors` (37 designs,
states pointer/hand/I-beam, idle auto-hide, trail, 8 click styles, 5 bursts), `fx14` (39 timed effects incl. 12 colour
grades), `templates14` (51 templates + 15 transitions), `timeline14` (snap, ripple delete, multi-delete, track
lock/hide/mute, markers), `tinyasr` (model catalogue, word parsing, VAD gaps, WAV decode).
Renderer: `render/backgrounds.ts`, `render/cursorArt14.ts`, `render/fx14.ts` (post effects on the composed frame),
`render/templates14.ts`; `compositor.ts` now handles preset/custom/video-blur backgrounds (animated ones keyed by a 66 ms
bucket, so preview == export), vertical modes (follow / blur / wallpaper / split with webcam in the bottom box), gallery
cursors + custom PNG/SVG cursor + trail + idle hide + click bursts, timed effects, v1.4 transitions (iris/ink circle,
wipes, blinds, pixelate, RGB split, flash, whip), and applies track hide/mute (`applyTracks`).
UI: `editor/Inspector.tsx` rewritten — vertical icon rail (Edit · Look · Camera · Cursor · Text · Effects · Templates ·
Audio · Project) + collapsible sections + "Search properties" across all sections; contextual selection section.
`editor/Panels14.tsx` (style presets, background gallery w/ categories/search/favourites/custom builder/my image/video
blur, TikTok panel, cursor gallery w/ live preview, effects gallery w/ thumbnails, template browser (v1.3 + v1.4) with
categories/search, media bin, shortcuts sheet). Timeline: magnet (N), markers (B, [ ]), shift-click multi-select,
Shift+Del ripple delete, right-click context menu, track lock/hide/mute on hover, `?` cheat-sheet. Editor toolbar
"TikTok 9:16" button converts the project + opens the TikTok panel; safe-zone guides drawn over the stage; export dialog
pre-selects the TikTok/Reels/Shorts preset for converted projects (exporter ignores the old Shorts reframe then).
Home: aspect filter (All/16:9/9:16/1:1) + duration chip (main reads aspect/duration from each project, cached by mtime).
Window: initial size now fits the work area (fix for 125/150 % DPI where 1360×860 DIP was larger than the screen; her
photo), maximised on small screens, min 960×600.
Floating recorder bar: `views/Bar.tsx` (`#bar` window: frameless, transparent, always-on-top, draggable,
`setContentProtection(true)` = excluded from captures). Record (dropdown: full screen / window… / region…), pause/resume,
stop, webcam toggle (shows the camera bubble), mic toggle + live level, timer, open main window, hide. Auto-shows at launch
(Settings → Recording: "Show the floating recorder bar…"), tray menu Show/Hide bar + Pause. Global hotkeys
Ctrl+Shift+R (start/stop) and Ctrl+Shift+P (pause/resume, editable in Settings). When the bar is visible the HUD is not
shown (the bar shows countdown/timer). Region = `#regionrec` overlay; the region is applied as a full-length zoom on the
recorded display (partial: the file still holds the whole display). Stop → main window restores and opens the Editor
with the new project (no dialog).
tinyasr: `electron/tinyasr.ts` + `electron/tinyasr-worker.ts` (Node worker thread running the official tinyasr
WebAssembly build — relaxed-SIMD with plain-SIMD fallback). Bundled in `resources/tinyasr/`: tinyasr*.wasm, bn.tzf.gz,
silero_vad.onnx.gz, tinylid.bin.gz, LICENSE + NOTICE (≈42 MB). Other languages download on first use from
`huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/<file>.gz` into userData/tinyasr (unpacked). `auto` =
tinylid over the catalogue languages. Default caption engine (Settings → Captions engine; whisper.cpp kept as fallback);
captions panel has an Engine switch and "Silence cut (VAD)" (gaps between VAD-segmented word timestamps). Word timestamps
feed transcript editing / kinetic captions unchanged. Attribution in Settings → About (Apache-2.0, YODAS CC BY 3.0,
Silero MIT). Native build: `native/tinyasr-cli.c` (small C host, reads a 16 kHz WAV, prints JSON) linked against
`libtinyasr.a` cross-compiled with `cargo build --release --features c-api --target x86_64-pc-windows-gnu` + mingw-w64
(`native/build-tinyasr-cli.sh`; 1st attempt failed only because rustup could not write ~/.profile, 2nd succeeded) →
`resources/tinyasr/tinyasr-cli.exe` (1.9 MB, static, system DLLs only). On Windows main runs it first (multithreaded);
any failure falls back to the WebAssembly worker. The same C source was built natively on Linux arm64 and produced the
same Bangla/English words as the WASM path; the .exe itself could not be executed here (no x86 Windows).
Self-test: `selftest14.ts` (run.v14): tinyasr Bangla/English/auto, project captions, 49 backgrounds (+animated motion
check), 12 styles, 37 cursors, 39 effects (pixel-diff check), 51 templates, TikTok convert ×4 modes + 9:16 export,
inspector layout at 1600×1000 / 1360×860 / 1280×720 (=1920×1080 @150 %) / 1536×864 (@125 %), timeline tools, Home
filter, floating bar (idle/recording), record→stop→editor through the bar's commands. Contact sheets:
backgrounds-sheet, styles-sheet, cursors-sheet, effects-sheet, templates-sheet. Sandbox note: Electron's net stack can't
reach Hugging Face here (proxy) → `TINYASR_MODELS=/dir bash scripts/selftest-run.sh` pre-seeds the English model.

## Stack
- Electron 45 (Chromium with WebCodecs), TypeScript, React 19, Vite 8 (renderer), esbuild (main/preload).
- `mediabunny` — demux/remux/decode/encode/mux (MP4 H.264, WebM VP9/VP8, AAC/Opus).
- `gifenc` — GIF export. `fflate` — unzip whisper.cpp in main.
- `uiohook-napi` — global mouse clicks + keydown *timing* (never key identity). Win32-x64 N-API prebuild is
  shipped unpacked (`asarUnpack`). If it fails to load, recording continues without clicks.
- `@mediapipe/tasks-vision` + bundled `selfie_segmenter.tflite` (offline) — webcam background blur/replace.
- `@sapphi-red/web-noise-suppressor` RNNoise WASM worklet (offline) — optional mic denoise.
- whisper.cpp (downloaded on first use, pinned release `b5907/whisper-bin-x64.zip`) + ggml tiny/base/small models.
- Cartesia TTS (`/tts/bytes`, API version `2026-08-14`, model `sonic-3.6`), OpenAI-compatible chat API, YouTube Data API v3 —
  all with the user's own keys, stored encrypted via Electron `safeStorage` (DPAPI on Windows) in `settings.json`
  (`secrets`), never sent to the renderer. All network calls with keys run in the main process.

## Layout
```
electron/        main.ts (windows, IPC, cliqzen-media:// protocol with Range, capture handler, hotkeys, tray,
                 recovery, helper windows), preload.ts (window.cliqzen API), settings.ts, secrets.ts,
                 telemetry.ts (cursor 60 Hz + clicks + key timing, 10 s crash snapshots), whisper.ts, ai.ts
                 (OpenAI-compatible + Cartesia), youtube.ts (loopback OAuth + PKCE, resumable upload), net.ts
src/core/        PURE TS, unit tested (vitest): types, spring (critically damped), zoom (auto-zoom clustering,
                 presets, typing zoom, evaluation), cursor (smoothing, clicks), timeline (cut/split/speed/freeze),
                 program (intro + clip + outro), captions (whisper JSON, grouping, SRT/VTT, fillers, translation
                 prompt), audioAnalysis (envelope, silence, ducking), reframe (Shorts crop), chapters, schedule,
                 layout, gradients (12 own), history (undo/redo), defaults (+ upgradeEdit for v1.0 projects)
src/renderer/    App (routing, recording flow, schedule, recovery), views/ (Home, Recorder, Settings, Hud, Aux =
                 draw overlay / teleprompter / camera preview), editor/ (Editor, Timeline, Inspector, Panels,
                 ExportDialog, tools), render/ (compositor, cursorArt, camfx), export/ (exporter, audio engine,
                 frames, writer), recording/ (session, finalize), project/, selftest.ts (headless harness)
src/renderer/public/  logo, mediapipe wasm, selfie model, rnnoise wasm+worklet, 3 generated music loops
resources/       icon.ico/png, installer.nsi, models/
scripts/         build-main.mjs, after-pack.cjs (resedit: icon + version info into Cliqzen.exe), package-win.mjs
```

## Data
Project folder `Documents\Cliqzen\Recording <date>\`: `screen.webm|mp4`, `webcam.webm`, `mic.webm`, `system.webm`,
`cursor.json`, `project.cliqzen` (JSON: media paths relative to the folder, `edit` state), `thumb.jpg`,
voiceover WAVs. While recording: `recording.lock` + `cursor.partial.json` (every 10 s) → crash recovery on next launch.
All edit times are **source ms** except overlays / voiceovers (main-output ms). Program = intro + clip + outro.

## Recording pipeline
getDisplayMedia (source chosen by our picker via `setDisplayMediaRequestHandler`, Windows loopback for system audio,
`cursor:'never'` requested) → separate MediaRecorders per stream (1 s timeslice, chunks streamed to disk via IPC —
constant memory for long recordings). Low-CPU mode records H.264 (hardware MF encoder on Windows) and remuxes to MP4;
otherwise VP9 WebM remuxed with cues. If the OS cursor could not be hidden, the custom cursor defaults to off.

## Build / test
```
npm install
npm test                 # vitest: 91 pure-logic tests (v1.0–v1.4 core modules)
bash scripts/selftest-fixture.sh   # builds /tmp/cz fixture + isolated profile (needs ffmpeg; WHISPER_DIR=/tmp/whisper.cpp for captions)
npm run build            # esbuild main+preload, vite renderer -> out/
npm start                # run locally
npx electron-builder --win --x64   # -> dist/win-unpacked (afterPack embeds icon with resedit; no wine needed)
node scripts/package-win.mjs       # -> dist/Cliqzen-<v>-win-x64.zip + dist/Cliqzen-Setup-<v>.exe (system makensis)
```
Headless verification (Linux): `CLIQZEN_SELFTEST=/tmp/cz/run.json CLIQZEN_USERDATA=/tmp/cz/profile CLIQZEN_WIN_W=1600 CLIQZEN_WIN_H=1000 xvfb-run -a electron . --no-sandbox --use-fake-device-for-media-stream --use-fake-ui-for-media-stream`
(needs xauth + GTK/NSS libs; whisper.cpp built from source on arm64 for the caption step). `CLIQZEN_USERDATA` / `CLIQZEN_WIN_*` only apply in self-test mode. The harness remuxes a cue-less recording, builds a project, runs captions (whisper.cpp), silence cut,
freeze, overlays, brand/intro/outro, music ducking, chapters, cam fx, exports MP4/Shorts/WebM/GIF, opens helper
windows, recovers a fake crashed recording and does a live (fake-device) recording; writes `selftest-result.json` + PNGs
(v1.2 adds export.png, home-dark/editor-dark/settings-dark.png). Latest screenshots: `preview/` (1600×1000, plus two at the default 1360×860).
Note: `capturePage` does not include the native caption buttons, so screenshots show an empty strip top-right.

## Known limitations / untested
- v1.4 not run on Windows: floating bar window (transparent/always-on-top/WDA exclude), tray "Show recorder bar",
  Ctrl+Shift+P global hotkey (note: it overrides Ctrl+Shift+P in other apps, e.g. VS Code, while Cliqzen runs — change it
  in Settings → Hotkeys), region picker overlay, tinyasr-cli.exe native path, Hugging Face model downloads (sandbox proxy;
  the URL was checked with curl), DPI scaling (emulated with window sizes 1280×720 / 1536×864).
- v1.4 partial: region recording records the whole display and frames the region with a full-length zoom; recorded
  cursor *type* (hand / I-beam) is not captured on Windows yet (the renderer maps `telemetry.cursorTypes` when present);
  window recording from the bar opens the recorder's window picker (one more click); tinylid auto-detect uses the first
  60 s; translated captions still lose word timing.
- Real Windows capture, loopback audio, WGC cursor hiding, DPI-scaling cursor mapping, uiohook clicks/keys,
  hardware encoders, safeStorage/DPAPI, whisper-cli.exe download/run, Cartesia, OpenAI, YouTube OAuth: written to
  the documented APIs, **not run on Windows here** (sandbox is Linux arm64).
- v1.3 Windows-only, not run here: scrcpy phone recording (needs USB debugging), scrolling screenshot, window-rect
  cursor mapping, Ctrl+Shift+S global hotkey (it overrides "Save as" in other apps while Cliqzen runs).
- v1.3 not exercised live: Cloudflare share deploy (needs the user's token; only the setup-error path and the Worker
  unit tests ran), Google Fonts download (sandbox offline; cached/offline path ran), AI co-editor + dubbing (mock server only).
- Size target: the Linux OpenH264 encoder ignores bitrate, so the self-test may land a few % off; Windows hardware
  encoders follow the bitrate, plus a second correction pass.
- Speed changes shift audio pitch (playbackRate). Translated captions lose word-level highlight.
- Facebook upload: stub (export presets only). Drawing overlay captures clicks while active (toggle it off to click apps).
- AAC is used when the platform encoder exists (Windows), else Opus in MP4.
- Exe is unsigned → SmartScreen "More info → Run anyway".

## Next steps
Test on real Windows (2 monitors, 125/150 % scaling, 60+ min recording), code signing, auto-update, MCP/agents, Facebook Graph upload, per-word caption editing, pitch-preserving speed (WSOLA), GPU (WebGL)
compositor for 4K60 preview, multi-clip import into one project.
