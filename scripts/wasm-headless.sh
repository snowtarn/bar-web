#!/usr/bin/env bash
# Run the wasm spring-headless under Node as if it were the native binary.
#
# Usage: scripts/wasm-headless.sh [engine args...]
#   WASM_BUILD_DIR=...  build with spring-headless.js and base/ (required)
#   NODE=...            Node binary (default: node on PATH)
#
# Before starting the engine, checks that this Node does not have a V8 bug
# (engine/wasm/node/splat-check.mjs, about 10 ms): emsdk
# 7.0.1's own Node 24.19 returns 0 from v128.load32_splat above 4 GiB in
# memory64, which desyncs the simulation. Node 26.13.1 is fine.
#
# The engine cannot find its own executable in wasm, so the build directory
# is passed as the isolation-mode data directory: base/ is found there.
# --only-local is always given: the wasm build has no real sockets (binding the
# game server's UDP port needs Emscripten's WebSocket emulation and fails), and
# a local game or replay needs none.
# The engine of the replay tool's recording (replay record); in its release bundle.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

SPLAT_CHECK="$(cd "$(dirname "$0")/.." && pwd)/engine/wasm/node/splat-check.mjs"

main() {
  local build=${WASM_BUILD_DIR:?set WASM_BUILD_DIR to a wasm build directory}
  local node=${NODE:-node}
  [[ -f $build/spring-headless.js ]] || die "no spring-headless.js in $build"
  "$node" "$SPLAT_CHECK" || die "$node ($("$node" --version)) fails the wasm64 splat check; use Node 26 or newer"
  exec "$node" "$build/spring-headless.js" --isolation-dir "$build" --only-local "$@"
}

main "$@"
