#!/usr/bin/env bash
# Run a command while holding one of the two build slots.
#
# Usage: scripts/with-build-slot.sh <command> [args...]
#   BUILD_SLOT_POLL=5   seconds between attempts while both slots are busy
#   BUILD_LOCK_DIR=...  lock folder (default $BAR_WEB_ROOT/locks); tests should share the real one
#
# The command inherits the lock's descriptor, so the slot is held until it and its children
# exit. It sees the slot number in $BUILD_SLOT.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

SLOTS=(1 2)

lock_dir() {
  echo "${BUILD_LOCK_DIR:-$(bar_web_root)/locks}"
}

# Sets SLOT and leaves the lock's fd open. Not in a command substitution, or the fd would close.
try_slots() {
  local slot fd
  for slot in "${SLOTS[@]}"; do
    exec {fd}>"$(lock_dir)/build-slot-$slot"
    if flock -n "$fd"; then
      SLOT=$slot
      return 0
    fi
    exec {fd}>&-
  done
  return 1
}

main() {
  (($# > 0)) || die "usage: $0 <command> [args...]"
  mkdir -p "$(lock_dir)"
  until try_slots; do
    log "both build slots busy, waiting"
    sleep "${BUILD_SLOT_POLL:-5}"
  done
  log "build slot $SLOT"
  export BUILD_SLOT=$SLOT
  exec "$@"
}

main "$@"
