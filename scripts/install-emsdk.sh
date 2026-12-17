#!/usr/bin/env bash
# Install the pinned Emscripten SDK under $BAR_WEB_ROOT/cache/emsdk.
#
# Usage: scripts/install-emsdk.sh
#   EMSDK_VERSION=7.0.1   emsdk tag and SDK release to install (the pin)
#   EMSCRIPTEN_PATCHES_DIR  the patches to Emscripten's own sources (default engine/emscripten)
#
# Clones emsdk at the tag into cache/emsdk/<version>, installs and activates
# that release, and prints the versions of emcc, its clang and its node. Safe
# to rerun: an existing install is reused. Use the toolchain with
#   source "$BAR_WEB_ROOT/cache/emsdk/<version>/emsdk_env.sh"
# Emscripten's own cache (system libraries, ports) stays inside the install.
#
# The patches in engine/emscripten/*.patch are applied to the installed Emscripten (-p1 from its
# root), each once: a rerun finds it applied. Each one is to go once the pinned release has it.

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

EMSDK_REPO=https://github.com/emscripten-core/emsdk.git
EMSDK_VERSION=${EMSDK_VERSION:-7.0.1}
PATCHES_DIR=${EMSCRIPTEN_PATCHES_DIR:-$(cd "$(dirname "$0")/.." && pwd)/engine/emscripten}

emsdk_dir() {
  echo "$(bar_web_root)/cache/emsdk/$EMSDK_VERSION"
}

clone_emsdk() {
  local dir=$1
  [[ -d $dir/.git ]] && return 0
  log "cloning emsdk $EMSDK_VERSION into $dir"
  mkdir -p "$(dirname "$dir")"
  git clone --quiet --depth 1 --branch "$EMSDK_VERSION" "$EMSDK_REPO" "$dir"
}

install_sdk() {
  local dir=$1
  log "installing and activating Emscripten $EMSDK_VERSION"
  "$dir/emsdk" install "$EMSDK_VERSION"
  "$dir/emsdk" activate "$EMSDK_VERSION"
}

# Apply each patch to the installed Emscripten's sources unless it is applied already.
apply_patches() {
  local root=$1/upstream/emscripten patch
  for patch in "$PATCHES_DIR"/*.patch; do
    [[ -f $patch ]] || continue
    if patch -p1 -R -s -f --dry-run -d "$root" -i "$patch" >/dev/null 2>&1; then
      log "already patched: $(basename "$patch")"
    else
      log "patching Emscripten: $(basename "$patch")"
      patch -p1 -s -d "$root" -i "$patch"
    fi
  done
}

# Print one "name: version" line per tool, from inside the activated SDK.
print_versions() {
  local dir=$1
  # shellcheck disable=SC1091
  source "$dir/emsdk_env.sh" >/dev/null 2>&1
  echo "emsdk: $EMSDK_VERSION"
  echo "emcc: $(emcc --version 2>/dev/null | head -n 1)"
  echo "clang: $("$EMSDK/upstream/bin/clang" --version | head -n 1)"
  echo "node: $EMSDK_NODE $("$EMSDK_NODE" --version)"
}

main() {
  local dir
  dir="$(emsdk_dir)"
  clone_emsdk "$dir"
  install_sdk "$dir"
  apply_patches "$dir"
  print_versions "$dir"
}

main "$@"
