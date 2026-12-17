#!/usr/bin/env bash
# Pack the replay tool's release bundle (files listed by replay-tool-files.ts) as one
# reproducible zstd tar under bar-web/, so `node bar-web/tools/replay/src/cli.ts` runs from it.
# Builds the scene package in this checkout first (docs/releases.md).
#
# Usage: scripts/pack-replay-tool.sh <out.tar.zst>

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
STAGING= # the staging folder, removed on exit

build_scene() {
  ensure_npm_packages "$REPO/renderer/ts/scene"
  npm --prefix "$REPO/renderer/ts/scene" run --silent build
}

# Copies the bundle's files into <dir>/bar-web and installs the tool's runtime packages there.
stage() {
  local dir=$1
  mkdir -p "$dir/bar-web"
  node "$REPO/scripts/replay-tool-files.ts" "$REPO" >"$dir/files.txt"
  tar -C "$REPO" -cf - -T "$dir/files.txt" | tar -C "$dir/bar-web" -xf -
  npm --prefix "$dir/bar-web/tools/replay" ci --omit=dev --no-audit --no-fund --loglevel=error
}

check_runs() {
  node "$1/bar-web/tools/replay/src/cli.ts" help >/dev/null || die "the bundle's replay tool does not run"
}

pack() {
  local dir=$1 out=$2
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$dir" -cf - bar-web |
    zstd -q -19 -T0 -f -o "$out"
}

main() {
  (($# == 1)) || die "usage: $0 <out.tar.zst>"
  local out
  out=$(realpath -m "$1")
  STAGING=$(mktemp -d)
  trap 'rm -rf "$STAGING"' EXIT
  log "building the scene package"
  build_scene
  log "staging the bundle"
  stage "$STAGING"
  check_runs "$STAGING"
  pack "$STAGING" "$out"
  log "replay tool bundle: $out ($(wc -l <"$STAGING/files.txt") files, $(du -h "$out" | cut -f1))"
}

main "$@"
