#!/usr/bin/env bash
# Build the native Linux engine with upstream's docker-build-v2/build.sh (all targets, in
# a build slot). Output: $RECOIL_DIR/build-<arch>-linux/install/.
#
# Usage: scripts/build-native.sh [cmake_flag...]
#   RECOIL_DIR=...   engine git checkout (default $BAR_WEB_ROOT/repos/recoil)
#   BUILD_JOBS=4     parallel jobs (default: every core)
#
# ccache is shared across checkouts in $BAR_WEB_ROOT/cache/ccache/<platform>.

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

platform() {
  case $(uname -m) in
    aarch64) echo arm64-linux ;;
    x86_64) echo amd64-linux ;;
    *) die "unsupported host architecture $(uname -m)" ;;
  esac
}

# Point upstream's per-checkout ccache mount at the shared cache. Never deletes.
link_ccache() {
  local engine=$1 platform=$2
  local shared link
  shared="$(bar_web_root)/cache/ccache/$platform"
  link="$engine/.cache/ccache-$platform"
  [[ -L $link ]] && return 0
  mkdir -p "$(dirname "$shared")" "$engine/.cache"
  if [[ -d $link ]]; then
    [[ -e $shared ]] && die "both $link and $shared exist; merge them by hand"
    log "moving $link to $shared"
    mv "$link" "$shared"
  fi
  mkdir -p "$shared"
  ln -s "$shared" "$link"
}

main() {
  local engine
  engine="$(recoil_dir)"
  [[ -x $engine/docker-build-v2/build.sh ]] || die "no engine checkout at $engine"
  link_ccache "$engine" "$(platform)"
  log "building $engine ($(platform))"
  local jobs=()
  [[ -z ${BUILD_JOBS:-} ]] || jobs=(--jobs "$BUILD_JOBS")
  "$SCRIPTS/with-build-slot.sh" "$engine/docker-build-v2/build.sh" "${jobs[@]}" linux "$@"
}

main "$@"
