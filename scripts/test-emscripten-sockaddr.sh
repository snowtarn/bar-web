#!/usr/bin/env bash
# Run tests/emscripten/sockaddr with the pinned Emscripten (wasm64) under Node. Fails
# without engine/emscripten/sockaddr-alignment.patch (applied by install-emsdk.sh).
#
# Usage: scripts/test-emscripten-sockaddr.sh
#   EMSDK_VERSION=7.0.1   installed emsdk to use (see install-emsdk.sh)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="$REPO/tests/emscripten/sockaddr"

main() {
  local env
  env="$(bar_web_root)/cache/emsdk/${EMSDK_VERSION:-7.0.1}/emsdk_env.sh"
  [[ -f $env ]] || die "no emsdk; run scripts/install-emsdk.sh"
  OUT=$(mktemp -d)
  trap 'rm -rf "$OUT"' EXIT
  # shellcheck disable=SC1090
  source "$env" >/dev/null 2>&1
  emcc -O1 -sMEMORY64=1 -Wno-deprecated --js-library "$SOURCE/library.js" "$SOURCE/test.c" -o "$OUT/test.js"
  node "$OUT/test.js"
}

main "$@"
