#!/usr/bin/env bash
# The light recorder's release file: scripts/release-recorder.sh's, of the version's light engine
# (engine/light/README.md), which records the same with much less memory, and with link-time
# optimization. scripts/light-recorder.patch comes on top of the light engine's patch. Its key is
# `scripts/recorder-key.sh --light`.
#
# Usage: scripts/release-light-recorder.sh <work dir> <out.tar.zst>

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/engine-lib.sh"

export ENGINE_EDITION=light WASM_LTO=1

main() {
  local patches
  patches=$(mktemp -d)
  # shellcheck disable=SC2064 # the folder's name as it is now
  trap "rm -rf '$patches'" EXIT
  cat "$(light_patch)" "$SCRIPTS/light-recorder.patch" >"$patches/recoil.patch"
  LIGHT_PATCHES_DIR=$patches "$SCRIPTS/release-recorder.sh" "$@"
}

main "$@"
