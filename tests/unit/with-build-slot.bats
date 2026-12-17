#!/usr/bin/env bats

load helpers

setup() {
  use_temp_root
  mkdir -p "$BAR_WEB_ROOT/locks"
}

# Hold build slot $1 for the rest of the test.
hold_slot() {
  exec {fd}>"$BAR_WEB_ROOT/locks/build-slot-$1"
  flock -n "$fd"
}

@test "runs the command and passes on its exit code" {
  run "$SCRIPTS/with-build-slot.sh" bash -c 'echo hello; exit 3'
  [ "$status" -eq 3 ]
  [[ "$output" == *hello* ]]
}

@test "takes slot 1 when both are free" {
  run "$SCRIPTS/with-build-slot.sh" printenv BUILD_SLOT
  [ "${lines[-1]}" = 1 ]
}

@test "takes slot 2 when slot 1 is held" {
  hold_slot 1
  run "$SCRIPTS/with-build-slot.sh" printenv BUILD_SLOT
  [ "${lines[-1]}" = 2 ]
}

@test "the command holds the slot while it runs" {
  run "$SCRIPTS/with-build-slot.sh" bash -c \
    "flock -n '$BAR_WEB_ROOT/locks/build-slot-1' true && echo free || echo held"
  [[ "$output" == *held* ]]
}

@test "waits while both slots are held" {
  hold_slot 1
  hold_slot 2
  run env BUILD_SLOT_POLL=0.1 timeout 1 "$SCRIPTS/with-build-slot.sh" true
  [ "$status" -eq 124 ]
  [[ "$output" == *"both build slots busy"* ]]
}

@test "no command is an error" {
  run "$SCRIPTS/with-build-slot.sh"
  [ "$status" -ne 0 ]
}

@test "BUILD_LOCK_DIR overrides the lock folder" {
  export BUILD_LOCK_DIR="$BATS_TEST_TMPDIR/machine-locks"
  run "$SCRIPTS/with-build-slot.sh" true
  [ -f "$BUILD_LOCK_DIR/build-slot-1" ]
}
