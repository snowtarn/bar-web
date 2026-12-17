#!/usr/bin/env bash
# A recorder release file from nothing but this checkout: the engine source
# (scripts/engine-source.sh into <work>/engine), the recording build of it
# (scripts/build-recorder.sh: wasm64 for Node), then scripts/pack-recorder.sh. The file runs
# on any machine with Node; its key is scripts/recorder-key.sh's.
#
# Usage: scripts/release-recorder.sh <work dir> <out.tar.zst>

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"

main() {
  (($# == 2)) || die "usage: $0 <work dir> <out.tar.zst>"
  local work engine build
  work=$(realpath -m "$1")
  engine=$work/engine
  build=$work/build-wasm64-node
  "$REPO/scripts/engine-source.sh" "$engine"
  "$REPO/scripts/install-emsdk.sh"
  WASM_ARCHS=wasm64 "$REPO/scripts/build-wasm-deps.sh"
  RECOIL_DIR=$engine WASM_BUILD_DIR=$build "$REPO/scripts/build-recorder.sh"
  "$REPO/scripts/pack-recorder.sh" "$build" "$engine/VERSION" "$2"
}

main "$@"
