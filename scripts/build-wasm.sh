#!/usr/bin/env bash
# Configure and build our headless engine for wasm with Emscripten: the patched
# engine with this repository's module (engine/RecoilModule.cmake: the render
# interface, and the recorder in Node builds) linked in.
#
# Usage: scripts/build-wasm.sh [cmake_flag...]
#   WASM_ARCH=wasm32     wasm32, or wasm64 for Memory64 (-m64)
#   WASM_ENV=node        node (runs under Node, see wasm-headless.sh), or web (an
#                        ES module for a page's worker, see browser-replay.sh)
#   WASM_AIS=none        the skirmish AIs linked in (statically, in rts/System/Platform/Wasm/StaticLibraries.c):
#                        none; nullai (NullAI, for replays with AI players and the sync
#                        test: the engine the site serves); or barb (NullAI and BARb, with
#                        BARb's series engine/barb/<version> applied: the engine a game against BARb
#                        loads). Explicit cmake flags given after it win.
#   WASM_LTO=0           1: link-time optimization (the engine's RECOIL_WASM_LTO), about 12 %
#                        faster simulation for a link of over a minute; the site's
#                        packages have it (build-site-engine.sh), local iteration need not
#   RECOIL_DIR=...       patched engine checkout (default $BAR_WEB_ROOT/repos/recoil)
#   WASM_BUILD_DIR=...   build directory (default $RECOIL_DIR/build-$WASM_ARCH,
#                        with a -web suffix for WASM_ENV=web)
#   EMSDK_VERSION=7.0.1  installed emsdk to use (see install-emsdk.sh)
#   NINJA_FLAGS=...      extra ninja flags, e.g. "-k 0" to see every failure
#   WASM_MODULE_DIR=...  our engine module (default this checkout's engine/)
#
# For a debugger that shows source lines, give the build -g:
#   scripts/build-wasm.sh "-DCMAKE_CXX_FLAGS_RELWITHDEBINFO=-O3 -g -DNDEBUG"
#
# Needs scripts/install-emsdk.sh and scripts/build-wasm-deps.sh first. The
# compile flags and the wasm platform come with the patch series (the engine's
# rts/build/cmake/Wasm/Toolchain.cmake); this script only picks the engine's
# options and adds our module. Compiles in a build slot, with the compiler
# cache in $BAR_WEB_ROOT/cache/ccache/wasm, shared by every checkout and work
# folder (compiler_cache).

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/engine-lib.sh"

MODULE_DIR="${WASM_MODULE_DIR:-$(cd "$SCRIPTS/../engine" && pwd)}"

EMSDK_VERSION=${EMSDK_VERSION:-7.0.1}
WASM_ARCH=${WASM_ARCH:-wasm32}
WASM_ENV=${WASM_ENV:-node}
WASM_AIS=${WASM_AIS:-none}
WASM_LTO=${WASM_LTO:-0}

# The engine's options for our headless wasm build (the toolchain defaults
# what wasm cannot build: mimalloc, sound, the dedicated server, the tests).
# The install prefix is only the engine's built-in data folder, which the wasm
# file system does not have either way (its data folder is the package's
# dataDir); without it the folder would be emsdk's sysroot on this machine.
ENGINE_OPTIONS=(
  -DCMAKE_BUILD_TYPE=RELWITHDEBINFO
  -DCMAKE_INSTALL_PREFIX=/opt/recoil
  -DCMAKE_EXE_LINKER_FLAGS=--profiling-funcs
)
# No -g: debug information makes the link twice as large in memory and keeps Binaryen from some
# of its passes. --profiling-funcs keeps the functions' names, for stack traces and profiles.
ENGINE_FLAGS="-O3 -DNDEBUG"

# The skirmish AIs of each WASM_AIS: NullAI is the C AI interface's; BARb's upstream (CircuitAI)
# and the C++ wrapper's test AI are never built.
ais_options() {
  case $1 in
    none) echo -DAI_TYPES=NONE ;;
    nullai) printf '%s\n' -DAI_TYPES=NATIVE '-DAI_EXCLUDE_REGEX=^(CppTestAI|BARb|CircuitAI)$' ;;
    barb) printf '%s\n' -DAI_TYPES=NATIVE '-DAI_EXCLUDE_REGEX=^(CppTestAI|CircuitAI)$' ;;
    *) die "WASM_AIS must be none, nullai or barb, not '$1'" ;;
  esac
}

activate_emsdk() {
  local env
  env="$(bar_web_root)/cache/emsdk/$EMSDK_VERSION/emsdk_env.sh"
  [[ -f $env ]] || die "no emsdk $EMSDK_VERSION; run scripts/install-emsdk.sh"
  # shellcheck disable=SC1090
  source "$env" >/dev/null 2>&1
}

check_arch() {
  case $WASM_ARCH in
    wasm32 | wasm64) ;;
    *) die "WASM_ARCH must be wasm32 or wasm64, not '$WASM_ARCH'" ;;
  esac
}

# The engine's LTO option for WASM_LTO, always given: a build folder keeps its cache.
lto_option() {
  case $1 in
    0) echo -DRECOIL_WASM_LTO=OFF ;;
    1) echo -DRECOIL_WASM_LTO=ON ;;
    *) die "WASM_LTO must be 0 or 1, not '$1'" ;;
  esac
}

check_env() {
  case $WASM_ENV in
    node | web) ;;
    *) die "WASM_ENV must be node or web, not '$WASM_ENV'" ;;
  esac
}

default_build_dir() {
  local suffix=
  [[ $WASM_ENV == node ]] || suffix=-$WASM_ENV
  echo "$1/build-$WASM_ARCH$suffix"
}

configure() {
  local engine=$1 build=$2 deps ais flags
  shift 2
  mapfile -t ais < <(ais_options "$WASM_AIS")
  deps="$(bar_web_root)/cache/wasm-deps/$EMSDK_VERSION/$WASM_ARCH"
  [[ -f $deps/lib/libIL.a ]] || die "no wasm deps in $deps; run scripts/build-wasm-deps.sh"
  [[ -f $engine/rts/build/cmake/Wasm/Toolchain.cmake ]] ||
    die "$engine has no rts/build/cmake/Wasm/Toolchain.cmake; apply the patch series (scripts/engine-patches.sh apply)"
  log "configuring $engine into $build"
  flags=$(compile_flags "$engine" "$build" "$deps")
  cmake -S "$engine" -B "$build" -G Ninja \
    -DCMAKE_TOOLCHAIN_FILE="$engine/rts/build/cmake/Wasm/Toolchain.cmake" \
    -DRECOIL_WASM_ARCH="$WASM_ARCH" -DRECOIL_WASM_ENV="$WASM_ENV" \
    -DCMAKE_C_COMPILER_LAUNCHER=ccache -DCMAKE_CXX_COMPILER_LAUNCHER=ccache \
    -DRECOIL_WASM_DEPS="$deps" -DRECOIL_EXTRA_MODULES="$MODULE_DIR" \
    "${ENGINE_OPTIONS[@]}" "-DCMAKE_CXX_FLAGS_RELWITHDEBINFO=$flags" \
    "-DCMAKE_C_FLAGS_RELWITHDEBINFO=$flags" "$(lto_option "$WASM_LTO")" "${ais[@]}" "$@"
}

compile() {
  local build=$1
  # shellcheck disable=SC2086
  nice -n 10 "$SCRIPTS/with-build-slot.sh" ninja -C "$build" ${NINJA_FLAGS:-} engine-headless
}

# The compiler cache, one for every build: a build of the same sources, module
# and build folder (build-site-engine.sh's work folder, whichever checkout runs
# it) compiles from it.
compiler_cache() {
  CCACHE_DIR="$(bar_web_root)/cache/ccache/wasm"
  CCACHE_MAXSIZE=15G
  export CCACHE_DIR CCACHE_MAXSIZE
}

# The compile flags, with each folder of this machine the compiler sees renamed
# (engine $1, build $2, deps $3; the module and emsdk): __FILE__ and the
# names of lambdas then name no folder of the building machine.
compile_flags() {
  local engine=$1 build=$2 deps=$3 emsdk
  emsdk="$(bar_web_root)/cache/emsdk/$EMSDK_VERSION"
  printf '%s' "$ENGINE_FLAGS -ffile-prefix-map=$build=/build" \
    " -ffile-prefix-map=$engine=/recoil -ffile-prefix-map=$MODULE_DIR=/module" \
    " -ffile-prefix-map=$deps=/deps -ffile-prefix-map=$emsdk=/emsdk"
}

main() {
  local engine build
  check_arch
  check_env
  ais_options "$WASM_AIS" >/dev/null
  lto_option "$WASM_LTO" >/dev/null
  engine="$(recoil_dir)"
  build="${WASM_BUILD_DIR:-$(default_build_dir "$engine")}"
  [[ -f $engine/CMakeLists.txt ]] || die "no engine checkout at $engine"
  activate_emsdk
  compiler_cache
  configure "$engine" "$build" "$@"
  compile "$build"
}

main "$@"
