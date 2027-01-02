#!/usr/bin/env bash
# A recorder release's key: `<engine tag>-<hash>`, the hash being the first 16 hex digits of a
# SHA-256 over every file the recorder is made from. A stored key's recorder is reused (docs/releases.md).
# The light recorder's (scripts/release-light-recorder.sh) ends in -light.
#
# Usage: scripts/recorder-key.sh [--light]

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"

INPUTS=(
  scripts/build-wasm-deps.sh
  scripts/build-recorder.sh
  scripts/build-wasm.sh
  scripts/engine-lib.sh
  scripts/engine-patches.sh
  scripts/engine-source.sh
  scripts/install-emsdk.sh
  scripts/pack-recorder.sh
  scripts/release-recorder.sh
)

inputs_hash() {
  local engine
  mapfile -t engine < <(engine_pathspecs)
  git -C "$REPO" ls-files -z -- "${engine[@]}" "${INPUTS[@]}" | sort -z |
    (cd "$REPO" && xargs -0 sha256sum) | sha256sum | cut -c1-16
}

main() {
  local suffix=
  case "$*" in
    "") ;;
    --light)
      suffix=-light
      INPUTS+=(scripts/light-recorder.patch scripts/release-light-recorder.sh)
      export ENGINE_EDITION=light
      ;;
    *) die "usage: $0 [--light]" ;;
  esac
  local tag
  tag=$(upstream_field tag)
  [[ -n $tag ]] || die "$(series_dir)/upstream.txt names no tag"
  echo "$tag-$(inputs_hash)$suffix"
}

main "$@"
