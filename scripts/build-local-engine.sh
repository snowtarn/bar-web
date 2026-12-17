#!/usr/bin/env bash
# Build the site's engine packages locally as the deploy does (build-site-engine.sh), in a
# kept work folder, to try engine/ changes in a local site. Idempotent; runs under the heavy
# lock, niced. Prints the package folders, default first, BARb second.
#
# Usage: scripts/build-local-engine.sh [--default-only | --barb-only]
#   LOCAL_ENGINE_WORK   kept work folder (default $BAR_WEB_ROOT/builds/live<version>/site-work)
#   LOCAL_ENGINE_OUT    package output (default <work>/packages); same contents are reused
#   WASM_LTO=1          0: no link-time optimization, about three minutes quicker

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

VARIANTS=(default barb)

parse_args() {
  case "$*" in
    "") ;;
    --default-only) VARIANTS=(default) ;;
    --barb-only) VARIANTS=(barb) ;;
    *) die "usage: $0 [--default-only | --barb-only]" ;;
  esac
}

work_dir() {
  echo "${LOCAL_ENGINE_WORK:-$(bar_web_root)/builds/live$(live_version)/site-work}"
}

build_variant() {
  local work=$1 out=$2 variant=$3 barb=()
  [[ $variant != barb ]] || barb=(--barb)
  nice -n 10 "$SCRIPTS/build-site-engine.sh" "${barb[@]}" --work "$work" --out "$out"
}

build_all() {
  local work out variant
  work=$(work_dir)
  out=${LOCAL_ENGINE_OUT:-$work/packages}
  for variant in "${VARIANTS[@]}"; do
    log "engine package: $variant"
    build_variant "$work" "$out" "$variant"
  done
}

main() {
  parse_args "$@"
  with_heavy_lock build_all
}

main "$@"
