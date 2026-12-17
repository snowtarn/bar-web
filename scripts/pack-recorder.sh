#!/usr/bin/env bash
# Pack a recorder build (scripts/build-wasm.sh, wasm64 for Node) as its release file: one zstd
# tar with VERSION (the engine's release tag) and build/, what scripts/wasm-headless.sh runs
# (spring-headless.js and .wasm, base/ and VERSION again, which the replay tool reads). Nothing
# of the build tree's settings goes in: the engine finds base/ in the folder it is given.
# Reproducible: names sorted, no owners, times zero.
#
# Usage: scripts/pack-recorder.sh <build dir> <VERSION file> <out.tar.zst>

set -euo pipefail
source "$(dirname "$0")/lib.sh"

STAGING= # the staging folder, removed on exit

main() {
  (($# == 3)) || die "usage: $0 <build dir> <VERSION file> <out.tar.zst>"
  local build=$1 version=$2 out file
  out=$(realpath -m "$3")
  for file in spring-headless.js spring-headless.wasm base; do
    [[ -e $build/$file ]] || die "no $file in $build"
  done
  [[ -s $version ]] || die "no engine version in $version"
  STAGING=$(mktemp -d)
  trap 'rm -rf "$STAGING"' EXIT
  mkdir "$STAGING/build"
  cp "$version" "$STAGING/VERSION"
  cp "$version" "$STAGING/build/VERSION"
  cp "$build/spring-headless.js" "$build/spring-headless.wasm" "$STAGING/build/"
  cp -rL "$build/base" "$STAGING/build/base"
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    -C "$STAGING" -cf - VERSION build | zstd -q -19 -T0 -f -o "$out"
  log "recorder: $out ($(du -h "$out" | cut -f1))"
}

main "$@"
