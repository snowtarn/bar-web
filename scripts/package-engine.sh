#!/usr/bin/env bash
# Package the engine's browser build for storage and publishing
# (pages/site/engine-package.ts): <out>/<engine>-i<live version>-<hash>/ with every
# file Brotli-compressed (<path>.br) and manifest.json, the engine page's manifest with
# addresses relative to it. A package is never written over: the same contents give
# the same name, and another build another one.
#
# Usage: scripts/package-engine.sh [--barb] [--wasm32 DIR] --out DIR
#   --out DIR         where the package's folder is made; its path is printed
#   --barb            package the build with BARb linked (BARB_WASM_BUILD_DIR, default the kept
#                     one, $BAR_WEB_ROOT/builds/live<version>/wasm64-web-barb), which a site names
#                     beside the engine (build-site.sh --engine-barb)
#   --wasm32 DIR      carry the 32-bit web build of the same engine (WASM_ARCH=wasm32, with BARb
#                     for --barb) beside it: its script and wasm, for browsers without 64-bit
#                     memory
#   WASM_BUILD_DIR    the web build (default: the kept one for this repository's
#                     live version, $BAR_WEB_ROOT/builds/live<version>/wasm64-web)

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT=
BARB=0
WASM32=
SETTINGS=

usage() {
  die "usage: $0 [--barb] [--wasm32 DIR] --out DIR"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --out) OUT=${2:-}; shift 2 ;;
      --barb) BARB=1; shift ;;
      --wasm32) WASM32=${2:-}; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n $OUT ]] || usage
}

# Refuses a build folder that is not a web build of the architecture (with BARb for --barb).
check_build() {
  local build=$1 arch=$2
  grep -q createSpringHeadless "$build/spring-headless.js" 2>/dev/null ||
    die "$build is not a web build (WASM_ENV=web scripts/build-wasm.sh)"
  grep -q "^RECOIL_WASM_ARCH:STRING=$arch$" "$build/CMakeCache.txt" ||
    die "$build is not a $arch build"
  ((BARB == 0)) || [[ -f $build/AI/Skirmish/BARb/stable/AIInfo.lua ]] ||
    die "$build has no BARb (WASM_AIS=barb scripts/build-wasm.sh)"
}

# The packer's options for the 32-bit build, if one is carried: its stripped wasm and its script.
wasm32_args() {
  [[ -n $WASM32 ]] || return 0
  local build
  build=$(realpath "$WASM32")
  check_build "$build" wasm32
  [[ $(source_dir "$build") == "$1" ]] || die "$build is not built from $1 (both builds must come from one source: scripts/build-local-engine.sh)"
  printf '%s\n' --wasm32 "$(stripped_wasm "$build")" --script32 "$build/spring-headless.js"
}

main() {
  parse_args "$@"
  local build src args wasm32=()
  if ((BARB == 1)); then build=$(barb_web_build_dir); else build=$(web_build_dir); fi
  build=$(realpath "$build")
  check_build "$build" wasm64
  src=$(source_dir "$build")
  args=$(wasm32_args "$src")
  [[ -z $args ]] || mapfile -t wasm32 <<<"$args"
  [[ -d $src/cont ]] || die "no engine source tree with cont/ for $build"
  SETTINGS=$(mktemp)
  trap 'rm -f "$SETTINGS"' EXIT
  rewrite_settings "$build" "$src" >"$SETTINGS"
  ensure_npm_packages "$REPO/pages"
  node "$REPO/pages/site/engine-package.ts" --build "$build" \
    --wasm "$(stripped_wasm "$build")" --script "$build/spring-headless.js" --cont "$src/cont" \
    --settings "$SETTINGS" --widget "$REPO/engine/widgets/sync_logger.lua" \
    --interface "$(live_version)" "${wasm32[@]}" --out "$OUT"
}

main "$@"
