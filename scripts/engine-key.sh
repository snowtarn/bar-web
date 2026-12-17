#!/usr/bin/env bash
# The site engine package's key: `<engine tag>-i<live version>-<hash>`, the hash being the
# first 16 hex digits of a SHA-256 over every tracked input of build-site-engine.sh. Same key,
# same package. The BARb package's key ends in -barb.
#
# Usage: scripts/engine-key.sh [--barb | --list]   (--list prints the tracked input files)

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"

INPUTS=(
  interface/src/definition/version.ts
  pages/player/replay/stand-in.mjs
  pages/site/engine-package.ts
  pages/site/lean-content.ts
  pages/site/zip-rewrite.ts
  scripts/build-site-engine.sh
  scripts/build-wasm-deps.sh
  scripts/build-wasm.sh
  scripts/engine-patches.sh
  scripts/engine-source.sh
  scripts/install-emsdk.sh
  scripts/engine-lib.sh
  scripts/package-engine.sh
)

inputs_hash() {
  local engine
  mapfile -t engine < <(engine_pathspecs)
  git -C "$REPO" ls-files -z -- "${engine[@]}" "${INPUTS[@]}" | sort -z |
    (cd "$REPO" && xargs -0 sha256sum) | sha256sum | cut -c1-16
}

input_files() {
  local engine
  mapfile -t engine < <(engine_pathspecs)
  git -C "$REPO" ls-files -- "${engine[@]}" "${INPUTS[@]}" | sort
}

main() {
  local suffix=
  case "$*" in
    "") ;;
    --barb) suffix=-barb ;;
    --list) input_files; return ;;
    *) die "usage: $0 [--barb | --list]" ;;
  esac
  local tag
  tag=$(upstream_field tag)
  [[ -n $tag ]] || die "$(series_dir)/upstream.txt names no tag"
  echo "$tag-i$(live_version)-$(inputs_hash)$suffix"
}

main "$@"
