#!/usr/bin/env bash
# The engine package that the contribute page records with (build-site.sh --engine-recorder): the
# light recorder built for Node (release-light-recorder.sh), linked again for browsers
# (link-web-recorder.sh) and packed (package-engine.sh). Its key is `scripts/engine-key.sh --recorder`.
# Prints the package's folder.
#
# Usage: scripts/build-web-recorder.sh --work DIR --out DIR
#   --work DIR       a new folder for the source and the builds; DIR/recorder-light.tar.zst is the
#                    same recorder for Node
#   --out DIR        where the package's folder is made
#   ENGINE_MIRROR    a local clone of upstream's repository (engine-source.sh)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

WORK=
OUT=

usage() {
  die "usage: $0 --work DIR --out DIR"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --work) WORK=${2:-}; shift 2 ;;
      --out) OUT=${2:-}; shift 2 ;;
      *) usage ;;
    esac
  done
  [[ -n $WORK && -n $OUT ]] || usage
}

main() {
  parse_args "$@"
  mkdir -p "$WORK" "$OUT"
  WORK=$(realpath "$WORK")
  "$SCRIPTS/release-light-recorder.sh" "$WORK" "$WORK/recorder-light.tar.zst" >&2
  "$SCRIPTS/link-web-recorder.sh" "$WORK/build-wasm64-node" "$WORK/build-wasm64-web" >&2
  WASM_BUILD_DIR=$WORK/build-wasm64-web "$SCRIPTS/package-engine.sh" --out "$OUT" | tail -n 1
}

main "$@"
