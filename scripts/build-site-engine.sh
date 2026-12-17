#!/usr/bin/env bash
# Build the engine package the site serves (scripts/package-engine.sh) from this checkout, in
# a kept work folder: the engine source (scripts/engine-source.sh from a local mirror of
# upstream's repository, made again only when the patch series changes), the wasm64 and the
# wasm32 web builds with the site's engine options (the compiler cache makes a rebuild of
# unchanged code quick), then the package, which carries both (the wasm32 one for browsers
# without 64-bit memory). scripts/engine-key.sh names what goes into it. Our engine module
# (engine/'s tracked files) is copied into the work folder beside the source and the builds,
# so the builds of one work folder share the compiler cache whichever checkout runs them, and
# no folder of the building machine gets into the package (build-wasm.sh renames them for the
# compiler; checked). Prints the package's folder.
#
# Usage: scripts/build-site-engine.sh [--barb] --work DIR --out DIR
#   --barb           the package with BARb linked (WASM_AIS=barb), which a site names beside
#                    its engine (build-site.sh --engine-barb); its key is engine-key.sh --barb
#   --work DIR       kept between runs, a folder per engine version: DIR/<version>/source (with
#                    source.key, the series' key it was made with), DIR/<version>/build-wasm64-web
#                    and DIR/<version>/build-wasm32-web (with -barb after them for --barb),
#                    DIR/<version>/module (engine/, copied again each run)
#   --out DIR        where the package's folder is made
#   ENGINE_VERSION   the engine version (scripts/engine-versions.sh; default: engine/default-version.txt)
#   ENGINE_MIRROR    the local clone of upstream's repository (default: the Recoil checkout,
#                    $BAR_WEB_ROOT/repos/recoil); set and empty: clone from upstream (CI)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/engine-lib.sh"

REPO="$(cd "$SCRIPTS/.." && pwd)"
WORK=
OUT=
#   WASM_LTO=1       link-time optimization (build-wasm.sh's WASM_LTO); the site's packages have it,
#                    0 only for local iteration (WASM_LTO=0 build-local-engine.sh), never for a
#                    package that is published
# The site's engine links NullAI (build-wasm.sh's WASM_AIS); --barb: BARb too.
AIS=nullai

usage() {
  die "usage: $0 [--barb] --work DIR --out DIR"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --barb) AIS=barb; shift ;;
      --work) WORK=${2:-}; shift 2 ;;
      --out) OUT=${2:-}; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n $WORK && -n $OUT ]] || usage
}

# A hash of the version's patch series, BARb's included: the engine source is made again when it
# changes.
series_key() {
  git -C "$REPO" ls-files -z -- "$(series_dir)" "$(barb_series_dir)" | sort -z |
    (cd "$REPO" && xargs -0 sha256sum) | sha256sum | cut -c1-16
}

# DIR/source for the series in this checkout, made from the mirror if it has another series.
engine_source() {
  local source=$WORK/source key
  key=$(series_key)
  if [[ ! -f $WORK/source.key || $(<"$WORK/source.key") != "$key" ]]; then
    rm -rf "$source" "$WORK/source.key"
    ENGINE_MIRROR=${ENGINE_MIRROR-$(recoil_dir)} "$SCRIPTS/engine-source.sh" "$source" >&2
    echo "$key" >"$WORK/source.key"
  fi
  echo "$source"
}

# WORK/module: the tracked files of this checkout's engine/, with their times (printed).
engine_module() {
  local module=$WORK/module
  rm -rf "$module"
  mkdir -p "$module"
  git -C "$REPO" ls-files -z -- engine | (cd "$REPO/engine" && sed -z 's|^engine/||' |
    tar --null -T - -cf -) | tar -xf - -C "$module"
  echo "$module"
}

# The web build of the architecture $1 from source $2 and module $3, in its folder under WORK
# (printed).
web_build() {
  local arch=$1 source=$2 module=$3 build=$WORK/build-$1-web
  [[ $AIS != barb ]] || build+=-barb
  WASM_ARCH=$arch WASM_ENV=web WASM_AIS=$AIS WASM_LTO=${WASM_LTO:-1} RECOIL_DIR=$source \
    WASM_MODULE_DIR=$module WASM_BUILD_DIR=$build \
    "$SCRIPTS/build-wasm.sh" >&2
  no_local_paths "$(stripped_wasm "$build")"
  echo "$build"
}

# Fails if the wasm $1, as the package carries it, names the work folder, this checkout or the
# workspace.
no_local_paths() {
  if grep -aqF -e "$WORK" -e "$REPO" -e "$(bar_web_root)" "$1"; then
    die "$1 names a folder of this machine ($WORK, $REPO or $(bar_web_root))"
  fi
}

main() {
  parse_args "$@"
  mkdir -p "$WORK" "$OUT"
  WORK=$(realpath "$WORK")/$(engine_version)
  mkdir -p "$WORK"
  local source module build build32 package=()
  [[ $AIS != barb ]] || package=(--barb)
  source=$(engine_source)
  module=$(engine_module)
  build=$(web_build wasm64 "$source" "$module")
  build32=$(web_build wasm32 "$source" "$module")
  WASM_BUILD_DIR=$build BARB_WASM_BUILD_DIR=$build \
    "$SCRIPTS/package-engine.sh" "${package[@]}" --wasm32 "$build32" --out "$OUT" | tail -n 1
}

main "$@"
