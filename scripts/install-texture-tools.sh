#!/usr/bin/env bash
# Install the pinned texture encoders of tools/replay/src/textures under
# $BAR_WEB_ROOT/cache/texture-tools (TEXTURE_TOOLS_DIR overrides it): Arm's ASTC
# encoder (astcenc, its own Linux release build for arm64 or x86-64) and etcpak
# (ETC2/EAC, built from its release source).
#
# Usage: scripts/install-texture-tools.sh [--dir]
#   --dir   only print the directory whose bin/ holds astcenc and etcpak
#
# etcpak's build wants CMake 3.29 or newer (Kitware's release for the host is used,
# beside the system's) and fetches Tracy (a profiler, compiled in but off) at
# its moving master branch; it is given Tracy's release source instead, so that
# every input is pinned here. Checksums: astcenc's from its release's
# release-sha256.txt, CMake's from its SHA-256 file, etcpak's and Tracy's from
# the first download (their releases publish none). Nothing is installed
# system-wide; does nothing if the pinned versions are already in place. To move
# a pin, change its version and checksum together.
#
# Needs a C++ compiler, Ninja, pkg-config and libpng's headers to build etcpak
# (Debian and Ubuntu: g++ ninja-build pkg-config libpng-dev); etcpak then runs
# with libpng's shared library.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

ASTCENC_VERSION=5.7.1
ETCPAK_VERSION=2.1
ETCPAK_SHA256=7b076ca044318bafeefef28bf5653f2fe6a21cc63f68f628fc696964925f695e
TRACY_VERSION=0.15.0
TRACY_SHA256=3d57da54aa67d7875da1e8fecd0bd5957675cef73c27dd52bffb6ab8d290a5e6
CMAKE_VERSION=4.5.1

# Per host: astcenc's archive, its binary (the widest SIMD the release builds for
# every machine of that kind), CMake's archive, with their checksums.
host_pins() {
  case $(uname -m) in
    aarch64)
      ASTCENC_ARCHIVE=linux-arm64 ASTCENC_BINARY=astcenc-neon CMAKE_ARCHIVE=linux-aarch64
      ASTCENC_SHA256=d87287e02e3fd335334dace5a6a1ffcb705ed5aa9d5a5c5624fa50860f665fde
      CMAKE_SHA256=3bec208f11ed96c173032eeaf97937c54dd246acefee22acd7794a6b4e70d536
      ;;
    x86_64)
      ASTCENC_ARCHIVE=linux-x64 ASTCENC_BINARY=astcenc-sse4.1 CMAKE_ARCHIVE=linux-x86_64
      ASTCENC_SHA256=f1d576f0801e7701548da78d782f4bf70dfde3673a238d1a2ac0ebd3511b2f37
      CMAKE_SHA256=83b71181fb62b4fe8f26067a9321448572e7a43bd04ff6c7f54a24c33698f16d
      ;;
    *) die "no texture tool pins for $(uname -m)" ;;
  esac
}

install_dir() {
  echo "${TEXTURE_TOOLS_DIR:-$(bar_web_root)/cache/texture-tools}/astcenc-$ASTCENC_VERSION-etcpak-$ETCPAK_VERSION"
}

# fetch URL FILE SHA256: download and check.
fetch() {
  log "downloading $1"
  curl -fsSL -A "Mozilla/5.0" -o "$2" "$1"
  echo "$3  $2" | sha256sum --check --quiet || die "checksum mismatch for $1"
}

install_astcenc() {
  local tmp=$1 dest=$2
  fetch "https://github.com/ARM-software/astc-encoder/releases/download/$ASTCENC_VERSION/astcenc-$ASTCENC_VERSION-$ASTCENC_ARCHIVE.zip" \
    "$tmp/astcenc.zip" "$ASTCENC_SHA256"
  mkdir -p "$tmp/astcenc"
  unzip -q "$tmp/astcenc.zip" -d "$tmp/astcenc"
  install -m 755 "$(find "$tmp/astcenc" -type f -name "$ASTCENC_BINARY" | head -n 1)" "$dest/bin/astcenc"
}

unpack() {
  mkdir -p "$2"
  tar -xzf "$1" -C "$2" --strip-components=1
}

# etcpak's build prerequisites, checked before anything is downloaded.
check_build_tools() {
  local tool
  for tool in c++ ninja pkg-config; do
    command -v "$tool" >/dev/null || die "etcpak's build needs $tool (see the header)"
  done
  pkg-config --exists libpng || die "etcpak's build needs libpng's headers (see the header)"
}

install_etcpak() {
  local tmp=$1 dest=$2
  fetch "https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-$CMAKE_ARCHIVE.tar.gz" \
    "$tmp/cmake.tar.gz" "$CMAKE_SHA256"
  fetch "https://github.com/wolfpld/tracy/archive/refs/tags/v$TRACY_VERSION.tar.gz" "$tmp/tracy.tar.gz" "$TRACY_SHA256"
  fetch "https://github.com/wolfpld/etcpak/archive/refs/tags/$ETCPAK_VERSION.tar.gz" "$tmp/etcpak.tar.gz" "$ETCPAK_SHA256"
  unpack "$tmp/cmake.tar.gz" "$tmp/cmake"
  unpack "$tmp/tracy.tar.gz" "$tmp/tracy"
  unpack "$tmp/etcpak.tar.gz" "$tmp/etcpak"
  "$tmp/cmake/bin/cmake" -S "$tmp/etcpak" -B "$tmp/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DMARCH_NATIVE=OFF -DCPM_tracy_SOURCE="$tmp/tracy" >&2
  "$tmp/cmake/bin/cmake" --build "$tmp/build" --target etcpak >&2
  install -m 755 "$tmp/build/etcpak" "$dest/bin/etcpak"
}

print_versions() {
  "$1/bin/astcenc" -help 2>&1 | head -n 1 || true
  echo "etcpak $ETCPAK_VERSION"
}

main() {
  local dest
  dest=$(install_dir)
  if [[ ${1:-} == --dir ]]; then
    echo "$dest"
    return
  fi
  if [[ -x $dest/bin/astcenc && -x $dest/bin/etcpak ]]; then
    log "texture tools already in $dest"
    print_versions "$dest"
    return
  fi
  host_pins
  check_build_tools
  tmp=$(mktemp -d) # global, so the EXIT trap still sees it
  trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/out/bin"
  install_astcenc "$tmp" "$tmp/out"
  install_etcpak "$tmp" "$tmp/out"
  mkdir -p "$(dirname "$dest")"
  rm -rf "$dest"
  mv "$tmp/out" "$dest"
  log "texture tools in $dest"
  print_versions "$dest"
}

main "$@"
