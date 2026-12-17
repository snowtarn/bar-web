#!/usr/bin/env bats

load helpers

@test "passes when enough space is free" {
  run "$SCRIPTS/check-disk.sh" 0 /
  [ "$status" -eq 0 ]
  [[ "$output" == *"GB free on /"* ]]
}

@test "fails below the minimum" {
  run "$SCRIPTS/check-disk.sh" 999999 /
  [ "$status" -ne 0 ]
  [[ "$output" == *"need at least 999999 GB"* ]]
}
