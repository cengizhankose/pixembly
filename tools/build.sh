#!/bin/sh
# Compile core/ to web/public/pixembly.wasm. Needs Blood 0.0.25, plus Clang with a wasm32 backend and
# wasm-ld of the same LLVM major version (a newer Clang writes bitcode an older wasm-ld cannot read).
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_CC="${BLOOD_CC:-/opt/homebrew/opt/llvm@22/bin/clang}"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@22/bin/wasm-ld}"
mkdir -p "$root/web/public"
cd "$root/core"
blood build pix.version --release --emit cdylib --target wasm32-unknown-unknown -o "$root/web/public/pixembly.wasm"
