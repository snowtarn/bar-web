#!/usr/bin/env bash
# Install the pinned shader validators for check.sh under $BAR_WEB_ROOT/cache/shader-tools:
# naga (cargo) and glslangValidator (built from source, no arm64 binary). Idempotent. Pins
# and glslang's checksum are below.
#
# Usage: scripts/install-shader-tools.sh [--dir]
#   --dir               only print the directory whose bin/ holds naga and glslangValidator
#   SHADER_TOOLS_DIR    install root (default $BAR_WEB_ROOT/cache/shader-tools)
#
# Needs cargo, cmake, ninja and a C++ compiler (the builds take a build slot).

set -euo pipefail
source "$(dirname "$0")/lib.sh"

NAGA_VERSION=31.0.1
GLSLANG_VERSION=16.7.0
GLSLANG_SHA256=68b6beb0d4575fdac61b0530a46a427993543124f751fd08954048b4bf6ec04e

install_dir() {
  echo "${SHADER_TOOLS_DIR:-$(bar_web_root)/cache/shader-tools}/naga-$NAGA_VERSION-glslang-$GLSLANG_VERSION"
}

check_build_tools() {
  local tool
  for tool in cargo cmake ninja c++; do
    command -v "$tool" >/dev/null || die "the shader tools' build needs $tool (see the header)"
  done
}

build_slot() {
  "$(dirname "$0")/with-build-slot.sh" nice -n 10 "$@"
}

install_naga() {
  build_slot cargo install naga-cli --version "$NAGA_VERSION" --locked --root "$1" >&2
}

install_glslang() {
  local tmp=$1 dest=$2
  log "downloading glslang $GLSLANG_VERSION"
  curl -fsSL -A "Mozilla/5.0" -o "$tmp/glslang.tar.gz" \
    "https://github.com/KhronosGroup/glslang/archive/refs/tags/$GLSLANG_VERSION.tar.gz"
  echo "$GLSLANG_SHA256  $tmp/glslang.tar.gz" | sha256sum --check --quiet ||
    die "checksum mismatch for glslang $GLSLANG_VERSION"
  mkdir -p "$tmp/glslang"
  tar -xzf "$tmp/glslang.tar.gz" -C "$tmp/glslang" --strip-components=1
  cmake -S "$tmp/glslang" -B "$tmp/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DENABLE_OPT=OFF \
    -DENABLE_GLSLANG_BINARIES=ON -DBUILD_EXTERNAL=OFF -DENABLE_CTEST=OFF >&2
  build_slot cmake --build "$tmp/build" --target glslang-standalone >&2
  install -m 755 "$tmp/build/StandAlone/glslang" "$dest/bin/glslangValidator"
}

main() {
  local dest
  dest=$(install_dir)
  if [[ ${1:-} == --dir ]]; then
    echo "$dest"
    return
  fi
  if [[ -x $dest/bin/naga && -x $dest/bin/glslangValidator ]]; then
    log "shader tools already in $dest"
    return
  fi
  check_build_tools
  tmp=$(mktemp -d) # global, so the EXIT trap still sees it
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/out/bin"
  install_naga "$tmp/out"
  install_glslang "$tmp" "$tmp/out"
  mkdir -p "$(dirname "$dest")"
  rm -rf "$dest"
  mv "$tmp/out" "$dest"
  log "shader tools in $dest"
  "$dest/bin/naga" --version
  "$dest/bin/glslangValidator" --version | head -n 1
}

main "$@"
