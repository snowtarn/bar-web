#!/usr/bin/env bats

load helpers

# Runs `$1` in a shell that has the check's functions, with the test's folder for temporary files.
in_check() {
  TMPDIR=$BATS_TEST_TMPDIR bash -c "source '$SCRIPTS/check.sh'; $1"
}

# shellcheck disable=SC2016 # expanded by the shell in_check starts
@test "what a step leaves in the temporary folder goes when the check ends" {
  run in_check 'mktemp -d >/dev/null; node -e "fs.mkdtempSync(os.tmpdir() + \"/left-\")"; ls "$TMPDIR" | wc -l'
  [ "$status" -eq 0 ]
  [ "$output" -eq 3 ] # the two, and the check's own list of times
  [ -z "$(ls "$BATS_TEST_TMPDIR")" ]
}

@test "the check's exit code is kept" {
  run in_check 'exit 7'
  [ "$status" -eq 7 ]
}

@test "a stopped check leaves nothing either" {
  run in_check 'mktemp >/dev/null; kill -TERM $$; sleep 1'
  [ "$status" -eq 143 ]
  [ -z "$(ls "$BATS_TEST_TMPDIR")" ]
}
