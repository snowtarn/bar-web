#!/usr/bin/env bats

load helpers

# The returning-visitors reader (scripts/telemetry-returning.py): its Python tests, and the
# script itself on a small export. Needs uv.

setup() {
  command -v uv >/dev/null || skip "uv is not installed"
}

@test "the reader's unit tests pass" {
  run uv run --no-project python -I "$BATS_TEST_DIRNAME/telemetry_returning_test.py"
  [ "$status" -eq 0 ]
}

@test "the reader prints the report of an export" {
  local csv="$BATS_TEST_TMPDIR/export.csv"
  printf 'id,session,visitor,seq,records\n1,aaaa,,0,[]\n' >"$csv"
  run "$SCRIPTS/telemetry-returning.py" "$csv"
  [ "$status" -eq 0 ]
  [[ "$output" == *"Batches: 1, without a visitor id: 1 (1 sessions)"* ]]
  [[ "$output" == *"Visitors: 0"* ]]
}
