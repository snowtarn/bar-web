#!/usr/bin/env bash
# The brotli encoder as WebAssembly for the contribute page, which encodes a recording in the
# browser: no browser compresses brotli by itself. Writes pages/contribute/brotli/brotli.wasm,
# which is kept in the repository. The version is the one in the Node that records elsewhere,
# so that both give the same bytes (pages/contribute/brotli/brotli.test.mjs compares them).
#
# Usage: scripts/build-brotli.sh
# Needs scripts/install-emsdk.sh first.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
BROTLI_VERSION=1.2.1
BROTLI_SHA256=98d35d11a78dc453aebb7d10c3748f3f73ff78c8267c0dc697b8631f67bf7e8f
EMSDK_VERSION=${EMSDK_VERSION:-7.0.1}
OUT=$REPO/pages/contribute/brotli

fetch_source() {
  local archive=$1/brotli.tar.gz
  curl -fsSL -o "$archive" "https://github.com/google/brotli/archive/refs/tags/v$BROTLI_VERSION.tar.gz"
  echo "$BROTLI_SHA256  $archive" | sha256sum --check --quiet || die "checksum mismatch for brotli"
  tar -xzf "$archive" -C "$1" --strip-components=1
}

compile() {
  local source=$1
  # shellcheck disable=SC1090
  source "$(bar_web_root)/cache/emsdk/$EMSDK_VERSION/emsdk_env.sh" >/dev/null 2>&1
  emcc -O3 -I "$source/c/include" "$OUT/pack.c" "$source"/c/enc/*.c "$source"/c/common/*.c \
    --no-entry -sSTANDALONE_WASM -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=2GB \
    -sEXPORTED_FUNCTIONS=_pack,_bound,_malloc,_free -o "$OUT/brotli.wasm"
}

main() {
  local work
  work=$(mktemp -d)
  # shellcheck disable=SC2064 # the folder's name as it is now
  trap "rm -rf '$work'" EXIT
  fetch_source "$work"
  compile "$work"
  log "$OUT/brotli.wasm ($(stat -c %s "$OUT/brotli.wasm") bytes)"
}

main
