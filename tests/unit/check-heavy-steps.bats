#!/usr/bin/env bats

load helpers

# check.sh's slow steps (the engine viewer and the built site) side by side in the background.
setup() {
  use_temp_root
  export CHECK_STAMP_DIR="$BATS_TEST_TMPDIR/stamps" HEAVY_LOCK_FILE="$BATS_TEST_TMPDIR/heavy.lock"
  # shellcheck source=../../scripts/check.sh
  source "$SCRIPTS/check.sh"
  REPO="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$REPO"
  EVENTS="$BATS_TEST_TMPDIR/events"
  stand_ins
}

# Stand-ins for the slow steps, defined after check.sh's: each notes its start and end, the
# viewer fails when asked.
# shellcheck disable=SC2317 # the stand-ins are called through check.sh
stand_ins() {
  engine_viewer_stamped() {
    echo "viewer start" >>"$EVENTS"
    step "engine viewer" sleep_then 1 "${VIEWER_STATUS:-0}"
    echo "viewer end" >>"$EVENTS"
  }
  built_site_stamped() {
    echo "site start" >>"$EVENTS"
    step "built site" sleep_then 1 0
    echo "site end" >>"$EVENTS"
  }
  sleep_then() {
    sleep "$1"
    return "$2"
  }
}

run_heavy() {
  FAILED=() TIMES=()
  heavy_steps_start
  heavy_steps_report >/dev/null 2>&1
}

@test "the slow steps run side by side" {
  run_heavy
  [ "$(sed -n 2p "$EVENTS")" != "viewer end" ]
  [ "$(sed -n 2p "$EVENTS")" != "site end" ]
}

@test "a slow step's failure and times reach the summary" {
  VIEWER_STATUS=1 run_heavy
  [ "${FAILED[*]}" = "engine viewer" ]
  [[ "${TIMES[*]}" == *"engine viewer"*"built site"* ]]
}

@test "the slow steps pass without failures" {
  run_heavy
  [ "${#FAILED[@]}" -eq 0 ]
}

@test "the node packages' steps do not wait for the slow steps beside them" {
  # shellcheck disable=SC2317 # called by node_package_steps
  node_lint_and_test() { echo "checked $1"; }
  FAILED=() TIMES=()
  sleep 30 &
  local slow=$! start=$SECONDS
  node_package_steps "a:" "b:" >/dev/null 2>&1
  kill "$slow"
  [ $((SECONDS - start)) -lt 10 ]
  [ "${#FAILED[@]}" -eq 0 ]
}
