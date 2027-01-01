#!/usr/bin/env bash
# Cross-builds resources/tinyasr/tinyasr-cli.exe (Windows x64) from tinyasr (Apache-2.0) + tinyasr-cli.c.
# Needs: rustup target x86_64-pc-windows-gnu, gcc-mingw-w64-x86-64. TINYASR=/path/to/tinyasr checkout.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); TINYASR=${TINYASR:-/tmp/tinyasr}
(cd "$TINYASR" && cargo build --release --features c-api --target x86_64-pc-windows-gnu)
x86_64-w64-mingw32-gcc -O2 -o /tmp/tinyasr-cli.exe "$HERE/tinyasr-cli.c" "$TINYASR/target/x86_64-pc-windows-gnu/release/libtinyasr.a" -lsynchronization -lws2_32 -luserenv -lntdll -lbcrypt -static
x86_64-w64-mingw32-strip -o "$HERE/../resources/tinyasr/tinyasr-cli.exe" /tmp/tinyasr-cli.exe
