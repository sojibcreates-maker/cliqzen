<p align="center"><img src="docs/icon.png" width="128" alt="Cliqzen – free screen recorder for Windows with auto zoom"></p>

<h1 align="center">Cliqzen — Screen Recorder & Auto-Zoom Video Editor for Windows 10/11</h1>

<p align="center">
<b>Record your screen, get automatic zoom on every click, and export polished demo videos, tutorials and TikTok/Reels/Shorts in minutes.</b><br>
A free Screen Studio alternative for Windows, with offline Bangla (বাংলা) auto captions.
</p>

<p align="center">
<a href="https://github.com/sojibcreates-maker/cliqzen/releases/latest"><b>⬇ Download for Windows</b></a> ·
<a href="#features">Features</a> ·
<a href="#faq">FAQ</a> ·
<a href="#বাংলায়">বাংলা</a>
</p>

<p align="center"><img src="preview/v1.4/editor-1360x860.png" width="860" alt="Cliqzen auto-zoom screen recording editor on Windows 11"></p>

## What is Cliqzen?

**Cliqzen** is a desktop **screen recorder for Windows 10 and Windows 11** that turns raw screen recordings into professional **product demos, software tutorials, YouTube videos and short-form vertical videos**. It tracks your mouse and clicks while you record, then adds **smooth auto zoom, cursor smoothing, click effects, backgrounds and captions** in the built-in **video editor** — no After Effects or Premiere needed.

Perfect for: YouTubers, SaaS founders, teachers, course creators, developers, support teams and anyone making **how-to videos**, **walkthroughs** or **app demos**.

## Features

### 🎥 Screen recording
- Full screen, window and region recording with **system audio + microphone**
- **Floating always-on-top recorder bar** — start/stop `Ctrl+Shift+R`, pause `Ctrl+Shift+P`
- **Webcam overlay** with background blur and green-screen (chroma key)
- **Android phone screen recording** over USB (scrcpy)
- Retakes / clip-based recording, teleprompter, scheduled recording
- Screenshot + scrolling screenshot + annotate tool

### 🔍 Auto zoom & cursor effects
- **Automatic zoom on clicks and typing** (Screen Studio-style auto zoom)
- Cursor smoothing, click ripples, spotlight effect, 3D tilt / perspective motion
- **37 cursor designs**, import your own PNG/SVG cursor, edit the cursor path

### ✂️ Video editor
- Timeline with trim, split, speed, snap, ripple edit and multi-select
- **Text-based editing** — edit the video by deleting words from the transcript
- Silence and filler-word removal, freeze frame, second video track, music ducking
- **49 backgrounds** (6 animated), gradients, wallpapers, device frames
- **12 style presets, 39 effects, 51 templates, 15 transitions**, lower-thirds and callouts
- Keystroke overlay, arrows, text, blur and **OCR auto-redaction** of emails and phone numbers

### 📱 TikTok, Reels & YouTube Shorts
- One-click **9:16 vertical video converter** (cursor-follow, blurred background, wallpaper or split layout)
- Also 1:1 and 4:5 for Instagram and Facebook

### 💬 Captions & AI
- **Offline auto captions** with tinyasr — great **Bangla / Bengali speech-to-text**, plus whisper.cpp fallback
- Kinetic / word-highlight caption styles, translation
- AI co-editor, AI voiceover and **AI dubbing** (uses your own API keys)
- Turn a recording into a **step-by-step guide** (screenshots + text)

### 📤 Export & share
- MP4 and GIF export, export presets for **YouTube, WhatsApp and Facebook**, file-size targets
- Share links on your own Cloudflare (password + view count)

### 🌐 Interface
- Modern "Warm Studio" light theme + dark theme
- English UI with a **বাংলা (Bangla) language toggle**

## Screenshots

| Floating recorder bar | TikTok / Reels 9:16 convert | Backgrounds |
|---|---|---|
| <img src="preview/v1.4/floating-bar.png" alt="Floating screen recorder bar for Windows"> | <img src="preview/v1.4/tiktok-follow.png" alt="Convert screen recording to TikTok vertical video"> | <img src="preview/v1.4/background-gallery.png" alt="Screen recording backgrounds and wallpapers"> |

| Bangla captions | Transcript editing | Cursor designs |
|---|---|---|
| <img src="preview/editor-bangla.png" alt="Bangla auto captions in a screen recorder"> | <img src="preview/v13-editor-transcript.png" alt="Text-based video editing by transcript"> | <img src="preview/v1.4/cursor-gallery.png" alt="Custom cursor designs for screen recordings"> |

## Download & install

1. Go to **[Releases](https://github.com/sojibcreates-maker/cliqzen/releases/latest)** and download the latest `Cliqzen-Setup-<version>.exe` (installer) or `Cliqzen-<version>-win-x64.zip` (portable).
2. Windows SmartScreen may warn because the app is not code-signed yet: click **More info → Run anyway**.
3. Requirements: Windows 10 or 11, 64-bit.

## FAQ

**Is Cliqzen free?**
Yes. The recorder and editor are free. Cloud/AI extras only use API keys you add yourself in Settings.

**Is Cliqzen a Screen Studio alternative for Windows?**
Yes — Screen Studio is Mac-only. Cliqzen brings auto zoom, cursor smoothing, backgrounds and polished exports to Windows.

**Does it work offline?**
Recording, editing, export and auto captions (tinyasr / whisper.cpp) all run on your PC.

**Does it support Bangla (Bengali)?**
Yes — offline Bangla speech-to-text captions are built in, and the app UI can switch to বাংলা.

**Can I make TikTok, Instagram Reels and YouTube Shorts?**
Yes — convert any recording to 9:16, 1:1 or 4:5 with one click.

## বাংলায়

**Cliqzen** হলো Windows 10/11-এর জন্য একটি ফ্রি **স্ক্রিন রেকর্ডার ও ভিডিও এডিটর**। রেকর্ড করার সময় মাউস ক্লিকে **অটো জুম** হয়, সাথে সুন্দর কার্সর, ব্যাকগ্রাউন্ড আর ইফেক্ট। অফলাইনে **বাংলা অটো ক্যাপশন (সাবটাইটেল)**, এক ক্লিকে **TikTok / Reels / Shorts** ভার্টিকাল ভিডিও, আর YouTube টিউটোরিয়াল, সফটওয়্যার ডেমো বা অনলাইন ক্লাসের ভিডিও বানানোর সব টুল এক জায়গায়। অ্যাপের ভাষা ইংরেজি বা বাংলা করা যায়।

## Build from source

```
npm install
npm test
npm run build
npx electron-builder --win --x64
node scripts/package-win.mjs
```
Large binaries are not committed: put the scrcpy Windows release in `resources/scrcpy/` and the tinyasr library + Bangla model in `resources/tinyasr/` (see [NOTES.md](NOTES.md)).

Tech: Electron, React, TypeScript, Vite, FFmpeg.

## Updates

Cliqzen checks GitHub Releases for a newer version when it opens (Settings → About → **Check for updates**). Pressing **Update** downloads the new installer inside the app, verifies it, installs silently and reopens Cliqzen — your settings and projects stay untouched. Turn the launch check off in Settings → About.

## License

Cliqzen is open source under the [MIT License](LICENSE). The Cliqzen name and logo/icon are not part of that license — forks must use their own name and icon.

## Third-party
tinyasr (Apache-2.0; models trained on YODAS, CC BY 3.0), scrcpy (Apache-2.0), tesseract.js (Apache-2.0), Electron (MIT), Lucide-style icons (ISC), Inter / Noto Sans Bengali / JetBrains Mono (OFL).

---
<sub>Keywords: screen recorder for Windows, free screen recorder, auto zoom screen recording, Screen Studio alternative for Windows, demo video maker, tutorial video editor, screen recorder with webcam, TikTok video converter, vertical video, Bangla subtitle generator, Bengali speech to text, বাংলা স্ক্রিন রেকর্ডার.</sub>

Made by Bonna.
