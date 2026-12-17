#!/usr/bin/env bash
# The engine surface engine/recoil/ uses (tools/engine-surface): the engine headers it includes
# and the declarations it uses. Fails when a file outside engine/recoil/ reaches the engine.
#
#   scripts/engine-surface.sh write   writes it to engine/recoil/surface.txt
#   scripts/engine-surface.sh check   fails when that file is not current
#   scripts/engine-surface.sh inputs  what it reads besides the repository (for check.sh's stamp)
#   LIBCLANG_PATH   default /usr/lib/llvm-23/lib (libclang1-23, libclang-common-23-dev)
#   WASM_BUILD_DIR  the kept web build whose compiler arguments it uses (default the live version's)
#   ENGINE_SOURCE   the engine source the build was configured from, when it has moved
# Exits 3 when there is no build or no libclang.
set -euo pipefail

source "$(dirname "$0")/engine-lib.sh"
REPO=$(cd "$(dirname "$0")/.." && pwd)
cd "$REPO"

SURFACE=engine/recoil/surface.txt
export LIBCLANG_PATH=${LIBCLANG_PATH:-/usr/lib/llvm-23/lib}

usage() {
  echo "usage: $0 write|check|inputs" >&2
  exit 2
}

need_tools() {
  local build=$1
  if [[ ! -f $build/build.ninja ]]; then
    echo "engine surface: no kept web build at $build" >&2
    exit 3
  fi
  if ! compgen -G "$LIBCLANG_PATH/libclang*.so*" >/dev/null; then
    echo "engine surface: no libclang in $LIBCLANG_PATH" >&2
    exit 3
  fi
}

surface() {
  local build=$1
  cargo run --quiet --release -p engine-surface -- "$build" "$REPO" ${ENGINE_SOURCE:+"$ENGINE_SOURCE"}
}

main() {
  [[ $# -eq 1 ]] || usage
  local build now
  build=$(web_build_dir)
  case $1 in
    inputs)
      echo "build $build $(stat -c %Y "$build/CMakeCache.txt" 2>/dev/null || echo none)"
      echo "libclang $(readlink -f "$LIBCLANG_PATH"/libclang*.so* 2>/dev/null | sort -u | head -n 1)"
      ;;
    write)
      need_tools "$build"
      now=$(surface "$build")
      printf '%s\n' "$now" >"$SURFACE"
      echo "wrote $SURFACE"
      ;;
    check)
      need_tools "$build"
      now=$(surface "$build")
      if ! diff -u "$SURFACE" <(printf '%s\n' "$now"); then
        echo "the engine surface changed: run scripts/engine-surface.sh write and commit $SURFACE" >&2
        exit 1
      fi
      ;;
    *) usage ;;
  esac
}

main "$@"
