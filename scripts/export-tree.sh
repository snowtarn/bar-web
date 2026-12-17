#!/usr/bin/env bash
# Copy an engine checkout's tracked files (with submodules) into a plain directory
# with a VERSION file, like a release tarball. <out-dir> must not exist.
#
# Usage: scripts/export-tree.sh <engine-checkout> <out-dir>
#
# VERSION holds the base release tag, so the version string Lua sees matches the reference.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

base_tag() {
  git -C "$1" describe --tags --abbrev=0 --match '[0-9]*'
}

copy_tracked() {
  local engine=$1 out=$2
  mkdir -p "$out"
  git -C "$engine" ls-files -z --recurse-submodules |
    rsync -a --from0 --files-from=- "$engine/" "$out/"
}

main() {
  (($# == 2)) || die "usage: $0 <engine-checkout> <out-dir>"
  local engine=$1 out=$2
  [[ ! -e $out ]] || die "out-dir exists: $out"
  copy_tracked "$engine" "$out"
  base_tag "$engine" >"$out/VERSION"
  log "exported $engine as $(cat "$out/VERSION") to $out"
}

main "$@"
