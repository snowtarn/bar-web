#!/usr/bin/env bats

load helpers

setup() {
  export END_GRACE=1 PIDS="$BATS_TEST_TMPDIR/pids" LOCK="$BATS_TEST_TMPDIR/lock"
  # shellcheck source=../../scripts/processes.sh
  source "$SCRIPTS/processes.sh"
}

# A script whose main holds $LOCK, starts a server that ignores being asked to end, notes both
# processes in $PIDS, then does $1.
script_that() {
  STOPPABLE="$BATS_TEST_TMPDIR/script.sh"
  make_executable "$STOPPABLE" <<EOF
source "$SCRIPTS/processes.sh"
enter_own_session "\$@"
main() {
  exec 9>"\$LOCK"
  flock 9
  (trap '' TERM; while true; do sleep 1; done) &
  echo "\$\$ \$!" >"\$PIDS"
  $1
}
main "\$@"
EOF
}

# Waits up to 10 s for a condition.
eventually() {
  local i
  for i in {1..100}; do
    ! "$@" 2>/dev/null || return 0
    sleep 0.1
  done
  return 1
}

noted() { [ -s "$PIDS" ]; }
none_left() {
  # shellcheck disable=SC2046 # two process ids
  ! any_alive $(<"$PIDS")
}

started_then_stopped_with() {
  script_that "sleep 60"
  "$STOPPABLE" 3>&- &
  eventually noted
  kill "-$1" "$!"
}

@test "a script's status and output come through its session" {
  script_that 'echo "said $*"; exit 7'
  run "$STOPPABLE" one "two three"
  [ "$status" -eq 7 ]
  [ "$output" = "said one two three" ]
}

@test "what a script leaves running ends with it" {
  script_that "true"
  "$STOPPABLE" 3>&-
  eventually none_left
}

@test "a stopped script ends its processes and frees its lock" {
  started_then_stopped_with TERM
  eventually none_left
  eventually flock --nonblock "$LOCK" true
}

@test "so does a script that is killed outright" {
  started_then_stopped_with KILL
  eventually none_left
  eventually flock --nonblock "$LOCK" true
}

@test "a command that speaks passes with its output and status" {
  talks() { echo one; echo two >&2; printf three; return 3; }
  run while_it_speaks 5 talks
  [ "$status" -eq 3 ]
  [ "$output" = $'one\ntwo\nthree' ]
}

@test "a slow command that goes on speaking is left alone" {
  slow() { for i in 1 2 3 4; do sleep 1; echo "$i"; done; }
  run while_it_speaks 3 slow
  [ "$status" -eq 0 ]
  [ "${lines[3]}" = 4 ]
}

@test "a silent command is ended with what it started, and its last line is told" {
  # shellcheck disable=SC2317 # called by while_it_speaks
  hangs() {
    sleep 60 3>&- &
    echo "$BASHPID $!" >"$PIDS"
    echo "step 3 of 4"
    wait
  }
  run while_it_speaks 2 hangs
  [ "$status" -eq 124 ]
  [[ $output == *"nothing said for 2 s"*"the last line was: step 3 of 4" ]]
  none_left
}

@test "a command is over when it ends, though something it left holds its output" {
  # shellcheck disable=SC2317 # called by while_it_speaks
  leaves() { sleep 20 3>&- & echo ended; }
  local start=$SECONDS
  run while_it_speaks 15 leaves
  [ "$output" = "ended" ]
  [ $((SECONDS - start)) -lt 10 ]
}
