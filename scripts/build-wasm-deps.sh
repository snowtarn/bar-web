#!/usr/bin/env bash
# Build the engine's third-party dependencies for wasm that Emscripten has no
# port for, into $BAR_WEB_ROOT/cache/wasm-deps/<emsdk version>/<arch>, for
# wasm32 and wasm64 (Memory64).
#
# Usage: scripts/build-wasm-deps.sh
#   EMSDK_VERSION=7.0.1        which installed emsdk to use (see install-emsdk.sh)
#   WASM_ARCHS="wasm32 wasm64" which architectures to build for
#
# - Emscripten ports: zlib, freetype and libpng (their wasm setjmp variants),
#   libjpeg and SDL2 (headers only
#   are used: the headless build stubs SDL) are built into emsdk's sysroot.
# - DevIL 1.8.0 (only libIL; the engine never links ILU or ILUT) with PNG and
#   JPEG support, from the upstream release tarball.
# - libcurl headers 8.11.1, for the engine's curl stub (rts/System/Platform/Wasm/CurlStub.c,
#   from the patch series).
# Downloads are pinned by sha256 and kept in cache/wasm-deps/src.

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

EMSDK_VERSION=${EMSDK_VERSION:-7.0.1}
WASM_ARCHS=${WASM_ARCHS:-wasm32 wasm64}
PORTS=(zlib freetype-legacysjlj libpng-mt-legacysjlj libjpeg sdl2)
DEVIL_URL=https://github.com/DentonW/DevIL/archive/refs/tags/v1.8.0.tar.gz
DEVIL_SHA256=52129f247b26fcb5554643c9e6bbee75c4b9717735fdbf3c6ebff08cee38ad37
CURL_URL=https://curl.se/download/curl-8.11.1.tar.xz
CURL_SHA256=c7ca7db48b0909743eaef34250da02c19bc61d4f1dcedd6603f109409536ab56

deps_root() {
  echo "$(bar_web_root)/cache/wasm-deps"
}

# prefix <arch>
prefix() {
  echo "$(deps_root)/$EMSDK_VERSION/$1"
}

# arch_flag <arch>: the compiler flag that selects the architecture.
arch_flag() {
  case $1 in
    wasm32) echo "" ;;
    wasm64) echo "-m64" ;;
    *) die "unknown wasm architecture '$1' (wasm32 or wasm64)" ;;
  esac
}

# devil_lib_dir <arch>: DevIL names its output directory by pointer size.
devil_lib_dir() {
  case $1 in
    wasm32) echo x86 ;;
    wasm64) echo x64 ;;
  esac
}

# embuilder_flags <arch>
embuilder_flags() {
  [[ $1 == wasm64 ]] && echo "--wasm64"
  return 0
}

activate_emsdk() {
  local env
  env="$(bar_web_root)/cache/emsdk/$EMSDK_VERSION/emsdk_env.sh"
  [[ -f $env ]] || die "no emsdk $EMSDK_VERSION; run scripts/install-emsdk.sh"
  # shellcheck disable=SC1090
  source "$env" >/dev/null 2>&1
}

# fetch <url> <sha256>: download once into src/, verify, print the path.
fetch() {
  local url=$1 sha=$2 file
  file="$(deps_root)/src/$(basename "$url")"
  if [[ ! -f $file ]]; then
    mkdir -p "$(dirname "$file")"
    curl -sfL -o "$file.part" "$url" || die "download failed: $url"
    mv "$file.part" "$file"
  fi
  echo "$sha  $file" | sha256sum --check --quiet - >&2 || die "checksum mismatch: $file"
  echo "$file"
}

# unpack <archive>: extract into a fresh directory next to it, print the root.
unpack() {
  local archive=$1 dir
  dir="${archive%.tar.*}"
  rm -rf "$dir"
  mkdir -p "$dir"
  tar -xf "$archive" -C "$dir" --strip-components=1
  echo "$dir"
}

# fetch_and_unpack <url> <sha256>: print the unpacked source root.
fetch_and_unpack() {
  local archive
  archive="$(fetch "$1" "$2")" || exit 1
  unpack "$archive"
}

# build_ports <arch>
build_ports() {
  local flags
  flags=$(embuilder_flags "$1")
  log "building Emscripten ports for $1: ${PORTS[*]}"
  # shellcheck disable=SC2086
  embuilder $flags build "${PORTS[@]}"
}

# port_library <arch> <name>: the port's static library. DevIL must be pointed
# at it: FindPNG only looks for a plain libpng.a, which the port build does not
# produce for wasm64, and DevIL then silently drops PNG support (every
# PNG fails to load and the engine stops at "Unable to load default cursor").
port_library() {
  echo "$EMSDK/upstream/emscripten/cache/sysroot/lib/$1-emscripten/lib$2.a"
}

# DevIL predates libjpeg 9 (boolean is an enum there, int-sized on wasm) and
# C++17 (it uses `register`), hence the extra flags. It must use the engine's
# exception and setjmp model (libpng errors longjmp through it).
# build_devil <arch> <unpacked source>
build_devil() {
  local arch=$1 src=$2 build common
  build="$src-build-$arch"
  common="$(arch_flag "$arch") -pthread -sSUPPORT_LONGJMP=wasm"
  log "building DevIL into $(prefix "$arch")"
  emcmake cmake -S "$src/DevIL" -B "$build" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
    -DCMAKE_C_FLAGS="$common" \
    -DCMAKE_CXX_FLAGS="$common -fwasm-exceptions -std=c++14 -DHAVE_BOOLEAN -Dboolean=int -DTRUE=1 -DFALSE=0" \
    -DIL_NO_TIF=1 -DIL_NO_EXR=1 -DIL_NO_JP2=1 -DIL_NO_MNG=1 -DIL_NO_LCMS=1 \
    -DIL_USE_DXTC_NVIDIA=0 -DIL_USE_DXTC_SQUISH=0 \
    -DPNG_LIBRARY="$(port_library "$arch" png-mt-legacysjlj)" \
    -DZLIB_LIBRARY="$(port_library "$arch" z)" -DJPEG_LIBRARY="$(port_library "$arch" jpeg)" >/dev/null
  grep -q '^IL_NO_PNG:BOOL=OFF' "$build/CMakeCache.txt" || die "DevIL ($arch) configured without PNG support"
  ninja -C "$build" IL >/dev/null
  install -D -m 644 "$build/lib/$(devil_lib_dir "$arch")/libIL.a" "$(prefix "$arch")/lib/libIL.a"
  mkdir -p "$(prefix "$arch")/include"
  cp -r "$src/DevIL/include/IL" "$(prefix "$arch")/include/"
}

# install_curl_headers <arch> <unpacked source>
install_curl_headers() {
  local arch=$1 src=$2
  log "installing curl headers into $(prefix "$arch")"
  mkdir -p "$(prefix "$arch")/include"
  cp -r "$src/include/curl" "$(prefix "$arch")/include/"
}

main() {
  local devil curl arch
  activate_emsdk
  for arch in $WASM_ARCHS; do
    arch_flag "$arch" >/dev/null
    build_ports "$arch"
  done
  devil="$(fetch_and_unpack "$DEVIL_URL" "$DEVIL_SHA256")"
  curl="$(fetch_and_unpack "$CURL_URL" "$CURL_SHA256")"
  for arch in $WASM_ARCHS; do
    build_devil "$arch" "$devil"
    install_curl_headers "$arch" "$curl"
    log "done: $(prefix "$arch")"
  done
}

main "$@"
