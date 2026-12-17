#!/usr/bin/env bats

load helpers

setup() {
  use_temp_root
  mkdir -p "$BATS_TEST_TMPDIR/src"
  echo hello >"$BATS_TEST_TMPDIR/src/map.txt"
  (cd "$BATS_TEST_TMPDIR/src" && 7z a -bd "$BATS_TEST_TMPDIR/map.sd7" map.txt >/dev/null)
}

@test "unpacks the archive into a new directory" {
  run "$SCRIPTS/extract-map.sh" "$BATS_TEST_TMPDIR/map.sd7" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  [ "$(cat "$BATS_TEST_TMPDIR/out/map.txt")" = hello ]
}

@test "refuses a directory that already has files" {
  mkdir "$BATS_TEST_TMPDIR/out"
  touch "$BATS_TEST_TMPDIR/out/other"
  run "$SCRIPTS/extract-map.sh" "$BATS_TEST_TMPDIR/map.sd7" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 1 ]
  [[ "$output" == *non-empty* ]]
}

@test "needs both arguments" {
  run "$SCRIPTS/extract-map.sh" onlyone
  [ "$status" -eq 2 ]
}
