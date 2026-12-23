#!/usr/bin/env bash
# The recording build: the engine's wasm64 build for Node with the recorder
# (scripts/build-wasm.sh, no skirmish AIs: a replay's AIs are in its commands).
# By default into the folder kept for this repository's layout version, where the replay
# tool looks (builds/i<layout version>/wasm64-node).
#
# Usage: scripts/build-recorder.sh [cmake_flag...]
#   RECOIL_DIR=...      patched engine checkout (default $BAR_WEB_ROOT/repos/recoil)
#   WASM_BUILD_DIR=...  build folder (default the kept one)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

SCRIPTS="$(cd "$(dirname "$0")" && pwd)"

main() {
  local build=${WASM_BUILD_DIR:-$(bar_web_root)/builds/i$(layout_version)/wasm64-node}
  WASM_ARCH=wasm64 WASM_ENV=node WASM_AIS=none WASM_BUILD_DIR=$build \
    "$SCRIPTS/build-wasm.sh" "$@"
}

main "$@"
