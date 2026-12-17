#!/usr/bin/env bash
# Generate engine/barb/<version>/generic-wrappers.patch: BARb's src/circuit/script at the
# pinned commit, rewritten by barb-generic-wrappers.sh. barb.patch applies on top.
#
# Usage: scripts/barb-patch.sh write|check <engine clone>
#   write   writes the patch
#   check   fails when the committed patch differs from a fresh one
#   ENGINE_VERSION=...       engine version (default: engine/default-version.txt)
#   ENGINE_PATCHES_DIR=...   series folder with upstream.txt (default engine/versions/<version>)
#   BARB_PATCHES_DIR=...     BARb series folder (default engine/barb/<version>)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

PATCHES_DIR=$(series_dir)
BARB_PATCHES_DIR=$(barb_series_dir)
BARB=AI/Skirmish/BARb
SCRIPT_DIR=src/circuit/script
PATCH_NAME=generic-wrappers.patch

usage() {
  die "usage: $0 write|check <engine clone>"
}

pinned_barb() {
  local clone=$1 commit
  commit=$(sed -n 's/^commit //p' "$PATCHES_DIR/upstream.txt")
  git -C "$clone" rev-parse "$commit:$BARB"
}

header() {
  printf '# %s: %s (the commit the tag pins), registrations rewritten for the generic calling convention.\n' "$BARB" "$1"
  printf '# Written by scripts/barb-patch.sh write; applied by scripts/engine-patches.sh apply.\n\n'
}

# Copies the script folder into a scratch repository so the diff is against the pinned commit.
generated_patch() (
  local clone=$1 commit work
  commit=$(pinned_barb "$clone")
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  git -C "$clone/$BARB" archive "$commit" "$SCRIPT_DIR" | tar -x -C "$work"
  git -C "$work" init -q
  git -C "$work" add -A
  "$SCRIPTS/barb-generic-wrappers.sh" "$work/$SCRIPT_DIR"/*.cpp "$work/$SCRIPT_DIR"/*.h 2>/dev/null
  header "$commit"
  git -C "$work" diff --full-index --no-color
)

cmd_write() {
  generated_patch "$1" >"$BARB_PATCHES_DIR/$PATCH_NAME"
  log "wrote $BARB_PATCHES_DIR/$PATCH_NAME"
}

cmd_check() {
  local fresh
  fresh=$(generated_patch "$1")
  [[ $fresh == "$(cat "$BARB_PATCHES_DIR/$PATCH_NAME")" ]] ||
    die "$PATCH_NAME differs from the one its script writes; run $0 write $1"
  log "$PATCH_NAME is the one its script writes"
}

main() {
  (($# == 2)) || usage
  case $1 in
    write) cmd_write "$2" ;;
    check) cmd_check "$2" ;;
    *) usage ;;
  esac
}

main "$@"
