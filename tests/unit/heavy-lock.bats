#!/usr/bin/env bats

load helpers
bats_require_minimum_version 1.5.0

setup() {
  # shellcheck source=../../scripts/lib.sh
  source "$SCRIPTS/lib.sh"
  export HEAVY_LOCK_FILE="$BATS_TEST_TMPDIR/locks/heavy.lock"
  mkdir -p "$BATS_TEST_TMPDIR/locks"
  touch "$HEAVY_LOCK_FILE"
}

# Holds the lock in another process (not a caller) until the printed pid is stopped.
hold_elsewhere() {
  (flock 9 && exec sleep 30) 9>>"$HEAVY_LOCK_FILE" >/dev/null 2>&1 &
  until ! flock -n "$HEAVY_LOCK_FILE" true; do sleep 0.05; done
  echo $!
}

@test "a free lock is not inherited" {
  run ! lock_inherited "$HEAVY_LOCK_FILE"
}

@test "a lock taken by a caller is inherited" {
  run flock "$HEAVY_LOCK_FILE" bash -c "source '$SCRIPTS/lib.sh'; lock_inherited '$HEAVY_LOCK_FILE'"
  [ "$status" -eq 0 ]
}

@test "a lock another process holds is not inherited" {
  pid=$(hold_elsewhere)
  run lock_inherited "$HEAVY_LOCK_FILE"
  kill "$pid"
  [ "$status" -ne 0 ]
}

@test "under an outer flock the command runs at once" {
  run timeout 10 flock "$HEAVY_LOCK_FILE" bash -c "source '$SCRIPTS/lib.sh'; with_heavy_lock echo ran"
  [ "$status" -eq 0 ]
  [ "$output" = ran ]
}

@test "under an outer with_heavy_lock the command runs at once, also in a background job" {
  run timeout 10 bash -c "source '$SCRIPTS/lib.sh'; inner() { with_heavy_lock echo ran & wait; }; with_heavy_lock inner"
  [ "$status" -eq 0 ]
  [ "$output" = ran ]
}

@test "a hold of another lock file does not count" {
  run timeout 10 bash -c "source '$SCRIPTS/lib.sh'; HEAVY_LOCK_HELD=/elsewhere/heavy.lock with_heavy_lock echo ran"
  [ "$status" -eq 0 ]
  [ "$output" = ran ]
}

@test "the command waits while another process holds the lock, then runs without its descriptor" {
  pid=$(hold_elsewhere)
  (sleep 1 && kill "$pid") >/dev/null 2>&1 &
  # shellcheck disable=SC2016 # expanded by the inner shell
  run with_heavy_lock bash -c 'echo "descriptor 9: $(readlink "/proc/$$/fd/9")"'
  [ "$status" -eq 0 ]
  [[ ${lines[0]} == *"waiting for the heavy lock"* ]]
  [[ ${lines[1]} != *"$HEAVY_LOCK_FILE"* ]]
}
