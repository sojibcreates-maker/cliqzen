#!/usr/bin/env bash
# Fetch/build the large binaries that are not committed (see .gitignore):
#   resources/scrcpy/   scrcpy 5.2 win64 + adb (Apache-2.0, SHA-256 pinned)
#   resources/tinyasr/  tinyasr wasm + native CLI + Bangla/VAD/tinylid models
# Needs: curl, unzip, git, cargo+rustup targets wasm32-unknown-unknown and
# x86_64-pc-windows-gnu, gcc-mingw-w64-x86-64. Used by .github/workflows/release.yml.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

SCRCPY_VER=5.2
SCRCPY_SHA=f5f70ed1f7fa09577f1b6d79743623bfd52f325c5e4d3c37eec6771d8234e0fa
TINYASR_COMMIT=388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454
HF_REV=0b8ad96
HF="https://huggingface.co/TelegramMessenger/TinyASR/resolve/$HF_REV/models"

mkdir -p resources/scrcpy resources/tinyasr .cache-resources

# --- scrcpy (official Genymobile release, checksum pinned) ---
if [ ! -f resources/scrcpy/scrcpy.exe ]; then
  curl -fL --retry 3 -o .cache-resources/scrcpy.zip \
    "https://github.com/Genymobile/scrcpy/releases/download/v$SCRCPY_VER/scrcpy-win64-v$SCRCPY_VER.zip"
  echo "$SCRCPY_SHA  .cache-resources/scrcpy.zip" | sha256sum -c -
  rm -rf .cache-resources/scrcpy-extract && mkdir -p .cache-resources/scrcpy-extract
  unzip -q .cache-resources/scrcpy.zip -d .cache-resources/scrcpy-extract
  cp -a .cache-resources/scrcpy-extract/scrcpy-win64-v$SCRCPY_VER/. resources/scrcpy/
fi
test -f resources/scrcpy/scrcpy.exe && test -f resources/scrcpy/adb.exe

# --- tinyasr models (Bangla bundled; other languages download in-app) ---
for f in bn.tzf.gz silero_vad.onnx.gz tinylid.bin.gz; do
  if [ ! -s "resources/tinyasr/$f" ]; then
    curl -fL --retry 3 -o "resources/tinyasr/$f.part" "$HF/$f"
    mv "resources/tinyasr/$f.part" "resources/tinyasr/$f"
  fi
  gzip -t "resources/tinyasr/$f"
done

# --- tinyasr engine: wasm (fallback) + native Windows CLI (primary) ---
if [ ! -f resources/tinyasr/tinyasr.wasm ] || [ ! -f resources/tinyasr/tinyasr-cli.exe ]; then
  if [ ! -d .cache-resources/tinyasr/.git ]; then
    git clone --filter=blob:none https://github.com/dkaraush/tinyasr.git .cache-resources/tinyasr
  fi
  git -C .cache-resources/tinyasr fetch --depth 1 origin "$TINYASR_COMMIT"
  git -C .cache-resources/tinyasr checkout -q "$TINYASR_COMMIT"
  # trim-paths needs Cargo 1.101+; older Cargo (e.g. the GitHub runner's
  # preinstalled Rust) rejects it and exits 101 before building anything.
  CARGO_VER="$(cargo --version | awk '{print $2}')"
  if [ "$(printf '%s\n%s\n' "1.101.0" "$CARGO_VER" | sort -V | head -n 1)" = "1.101.0" ]; then
    export CARGO_PROFILE_RELEASE_TRIM_PATHS=all
  else
    echo "cargo $CARGO_VER < 1.101: building tinyasr without trim-paths"
  fi
  (
    cd .cache-resources/tinyasr/web/wasm
    RUSTFLAGS="-C target-feature=+simd128" cargo build --release --target wasm32-unknown-unknown
    cp target/wasm32-unknown-unknown/release/tinyasr_web.wasm "$ROOT/resources/tinyasr/tinyasr.wasm"
    RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd" cargo build --release --target wasm32-unknown-unknown --target-dir target/relaxed
    cp target/relaxed/wasm32-unknown-unknown/release/tinyasr_web.wasm "$ROOT/resources/tinyasr/tinyasr-relaxed.wasm"
  )
  TINYASR="$ROOT/.cache-resources/tinyasr" bash native/build-tinyasr-cli.sh
  cp .cache-resources/tinyasr/LICENSE resources/tinyasr/LICENSE 2>/dev/null || true
  cp .cache-resources/tinyasr/NOTICE resources/tinyasr/NOTICE 2>/dev/null || true
fi
test -f resources/tinyasr/tinyasr.wasm && test -f resources/tinyasr/tinyasr-relaxed.wasm && test -f resources/tinyasr/tinyasr-cli.exe

echo "resources ready:"
du -sh resources/scrcpy resources/tinyasr
ls -la resources/tinyasr
