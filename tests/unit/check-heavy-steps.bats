#!/usr/bin/env bats

load helpers

# check.sh's slow steps (the engine viewer and the built site) side by side in the background.
setup() {
  use_temp_root
  export CHECK_STAMP_DIR="$BATS_TEST_TMPDIR/stamps" HEAVY_LOCK_FILE="$BATS_TEST_TMPDIR/heavy.lock"
  # check.sh sets an EXIT trap of its own; with bats' replaced, a failure goes unreported.
  local bats_trap
  bats_trap=$(trap -p EXIT)
  # shellcheck source=../../scripts/check.sh
  source "$SCRIPTS/check.sh"
  eval "$bats_trap"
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

start_heavy() {
  FAILED=() TIMES=()
  heavy_steps_start
}

run_heavy() {
  start_heavy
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

# Both give up after a while, which fails the test.
until_file() { in_time test -e "$1"; }
until_said() { in_time grep -qF "$1" "$EVENTS"; }
in_time() {
  local end=$((SECONDS + 30))
  until "$@"; do
    ((SECONDS < end)) || return 1
    sleep 0.1
  done
}

@test "what a slow step says is printed as it says it, once, with the step's name" {
  # shellcheck disable=SC2317 # called through check.sh
  engine_viewer_stamped() { echo "frame 1"; until_file "$BATS_TEST_TMPDIR/seen"; echo "frame 2"; }
  start_heavy
  heavy_steps_report >"$EVENTS" 2>&1 &
  local report=$!
  until_said "[viewer] frame 1"
  touch "$BATS_TEST_TMPDIR/seen"
  until_said "[viewer] frame 2"
  wait "$report"
  [ "$(grep -c "frame 1" "$EVENTS")" -eq 1 ]
}

@test "what the slow steps said before they are reported is printed too" {
  # shellcheck disable=SC2317 # called through check.sh
  engine_viewer_stamped() { echo "frame 1"; }
  start_heavy
  wait "$HEAVY_PID"
  heavy_steps_report >"$EVENTS" 2>&1
  [ "$(grep -c "frame 1" "$EVENTS")" -eq 1 ]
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

@test "more node packages than run side by side are each waited for without complaint" {
  # shellcheck disable=SC2317 # called by node_package_steps
  node_lint_and_test() { sleep 0.2; [ "$1" != c ]; }
  FAILED=() TIMES=()
  CHECK_JOBS=2 node_package_steps "a:" "b:" "c:" "d:" "e:" >/dev/null 2>"$EVENTS"
  run grep "no such job" "$EVENTS"
  [ "$status" -eq 1 ]
  [ "${FAILED[*]}" = "node c" ]
}

@test "a step that skipped itself is named in the summary, and not stamped" {
  # shellcheck disable=SC2317 # called by run_and_stamp
  skips() { echo "no web build" >"$CHECK_SKIP_FILE"; }
  FAILED=() TIMES=()
  run_and_stamp "engine viewer" skips key 2>/dev/null
  [[ "${TIMES[*]}" == *"engine viewer (NOT CHECKED: no web build)"* ]]
  [ ! -e "$CHECK_STAMP_DIR" ]
}

@test "a step that hangs fails" {
  FAILED=() TIMES=()
  END_GRACE=1 CHECK_SILENCE=1 step "engine viewer" sleep 60 >/dev/null 2>&1
  [ "${FAILED[*]}" = "engine viewer" ]
}
