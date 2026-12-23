#!/usr/bin/env bats

load helpers

# An engine source with the test's pins and start script, their content already fetched.
setup() {
  use_temp_root
  unset PR_DOWNLOADER
  SOURCE="$BATS_TEST_TMPDIR/source" OUT="$BATS_TEST_TMPDIR/out" ENGINE="$BATS_TEST_TMPDIR/spring-headless"
  mkdir -p "$SOURCE/.github/workflows" "$SOURCE/test/synctest" "$BAR_WEB_ROOT/data/synctest"
  printf 'env:\n  MAP: "Some Map 1.0"\n  GAME: "Some Game test-1-abc"\n' >"$SOURCE/.github/workflows/synctest.yml"
  echo 'gametype=Some Game @VERSION@;mapname=@MAPNAME@;' >"$SOURCE/test/synctest/synctest-startscript.txt"
  echo "Some Game test-1-abc / Some Map 1.0" >"$BAR_WEB_ROOT/data/synctest/.fetched"
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$ENGINE" <<<'echo "{\"digest\": \"abc=\"}" >"$3/synctest_synchash.json"'
}

@test "prints the digest of the pinned game and map" {
  run "$SCRIPTS/run-synctest.sh" "$ENGINE" "$SOURCE" "$OUT"
  [ "$status" -eq 0 ]
  [ "${lines[-1]}" == "abc=" ]
  grep -qx 'gametype=Some Game test-1-abc;mapname=Some Map 1.0;' "$OUT/startscript.txt"
}

@test "fetches a game that is not there yet, once" {
  rm "$BAR_WEB_ROOT/data/synctest/.fetched"
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$BATS_TEST_TMPDIR/pr-downloader" <<<'echo "$*" >>"$BAR_WEB_ROOT/calls"'
  "$SCRIPTS/run-synctest.sh" "$ENGINE" "$SOURCE" "$OUT"
  "$SCRIPTS/run-synctest.sh" "$ENGINE" "$SOURCE" "$OUT-2"
  [ "$(wc -l <"$BAR_WEB_ROOT/calls")" -eq 1 ]
  grep -q -- '--download-game Some Game test-1-abc --download-map Some Map 1.0' "$BAR_WEB_ROOT/calls"
}

@test "an engine that fails or writes no digest fails the test" {
  make_executable "$ENGINE" <<<'exit 3'
  run "$SCRIPTS/run-synctest.sh" "$ENGINE" "$SOURCE" "$OUT"
  [[ $status -ne 0 && $output == *"the engine failed"* ]]
  make_executable "$ENGINE" <<<'exit 0'
  run "$SCRIPTS/run-synctest.sh" "$ENGINE" "$SOURCE" "$OUT-2"
  [[ $status -ne 0 && $output == *"no digest"* ]]
}
