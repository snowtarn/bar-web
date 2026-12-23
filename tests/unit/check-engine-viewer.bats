#!/usr/bin/env bats

load helpers

REPLAY="2026-11-26_22-55-07-134_Isidis crack 1.1_2026.09.03.sdfz"

setup() {
  use_temp_root
  export WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build" CHECK_MIN_FREE_GB=0
  export BROWSER_REPLAY="$BATS_TEST_TMPDIR/bin/browser-replay.sh" CALLS="$BATS_TEST_TMPDIR/calls"
  make_executable "$BROWSER_REPLAY" <<'EOF'
echo "WASM_BUILD_DIR=$WASM_BUILD_DIR $*" >>"$CALLS"
mkdir -p "${@: -1}/browser"
EOF
  export CHECK_SITE="$BATS_TEST_TMPDIR/bin/check-site.sh"
  make_executable "$CHECK_SITE" <<'EOF'
echo "check-site $*" >>"$CALLS"
echo "ok: the page"
EOF
}

# A web build, the 1v1's replay and a content folder.
have_everything() {
  mkdir -p "$WASM_BUILD_DIR" "$BAR_WEB_ROOT/data/content"
  touch "$WASM_BUILD_DIR/spring-headless.js"
  fetched_replay cbb8086b6cc2a20ac6cf46905768f95d "$REPLAY"
}

@test "runs the 1v1 in the viewer, headless, with its checks" {
  have_everything
  run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  grep -q -- "WASM_BUILD_DIR=$WASM_BUILD_DIR --headless --viewer .* --view check=3000 " "$CALLS"
  grep -q -- "$REPLAY $BATS_TEST_TMPDIR/out" "$CALLS"
}

@test "then checks a large selection on the run's site" {
  have_everything
  run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  grep -q -- "check-site --site $BATS_TEST_TMPDIR/out/site --selection 200,box --selection-from 3000 " "$CALLS"
}

@test "keeps the browser profiles between runs, one for the run and one for the selection check" {
  have_everything
  run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  profiles="$BAR_WEB_ROOT/cache/viewer-check"
  grep -q -- "--profile $profiles/profile-run --port 8139 " "$CALLS"
  grep -q -- "--profile $profiles/profile-selection --out" "$CALLS"
}

@test "a kept profile is used again; CHECK_FORCE=1 starts from empty ones" {
  have_everything
  profiles="$BAR_WEB_ROOT/cache/viewer-check"
  mkdir -p "$profiles/profile-run" "$profiles/profile-selection"
  touch "$profiles/profile-run/downloaded" "$profiles/profile-selection/downloaded"
  run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out1"
  [ -e "$profiles/profile-run/downloaded" ]
  CHECK_FORCE=1 run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out2"
  [ ! -e "$profiles/profile-run/downloaded" ]
  [ ! -e "$profiles/profile-selection/downloaded" ]
}

@test "fails when the run fails" {
  have_everything
  echo "exit 1" >>"$BROWSER_REPLAY"
  run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
}

@test "skips, saying why, without a web build" {
  have_everything
  rm "$WASM_BUILD_DIR/spring-headless.js"
  run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped: no web build at $WASM_BUILD_DIR"* ]]
  [ ! -f "$CALLS" ]
}

@test "skips, saying why, without the replay" {
  have_everything
  rm "$BAR_WEB_ROOT/data/replays/$REPLAY"
  run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped: the replay is not here"* ]]
}

@test "skips, saying why, when the replay was never fetched" {
  have_everything
  rm -r "$BAR_WEB_ROOT/cache/bar-api"
  run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped: the replay is not here (replay fetch cbb8086b6cc2a20ac6cf46905768f95d)"* ]]
}

@test "skips, saying why, when memory is short" {
  have_everything
  CHECK_MIN_FREE_GB=100000 run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"GB of memory available"* ]]
  [ ! -f "$CALLS" ]
}

@test "without WASM_BUILD_DIR it looks for the kept build" {
  unset WASM_BUILD_DIR
  run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped: no web build at $BAR_WEB_ROOT/builds/live"*"/wasm64-web"* ]]
}

# A `free` that reports $1 GB of memory available.
free_reports() {
  make_executable "$BATS_TEST_TMPDIR/free-bin/free" <<<"echo 'Mem: 0 0 0 0 0 $1'"
  export PATH="$BATS_TEST_TMPDIR/free-bin:$PATH"
}

@test "with room for two engines, the selection check runs beside the run" {
  have_everything
  free_reports 100
  CHECK_MIN_FREE_GB=8 run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  grep -q -- "check-site --site $BATS_TEST_TMPDIR/out/site --selection 200,box" "$CALLS"
  [[ "$output" == *"selection check: ok: the page"* ]]
}

@test "with room for one engine, the selection check waits for the run" {
  have_everything
  free_reports 10
  CHECK_MIN_FREE_GB=8 run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  [[ "$output" != *"selection check:"* ]]
}

@test "a failing selection check fails the check, beside the run too" {
  have_everything
  free_reports 100
  echo "exit 1" >>"$CHECK_SITE"
  CHECK_MIN_FREE_GB=8 run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
}

@test "a run that ends before its site is there fails without the selection check" {
  have_everything
  make_executable "$BROWSER_REPLAY" <<<"exit 1"
  free_reports 100
  CHECK_MIN_FREE_GB=8 run "$SCRIPTS/check-engine-viewer.sh" "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [ ! -f "$CALLS" ]
}

@test "--inputs names the web build's files by hash and the replay by name and size" {
  have_everything
  echo 2026.09.03 >"$WASM_BUILD_DIR/VERSION"
  run "$SCRIPTS/check-engine-viewer.sh" --inputs
  [ "$status" -eq 0 ]
  [[ "$output" == *"VERSION "* && "$output" == *"spring-headless.js "* && "$output" == *"replay $REPLAY 0"* ]]
}

@test "a skip writes its reason to CHECK_SKIP_FILE" {
  have_everything
  rm "$WASM_BUILD_DIR/spring-headless.js"
  CHECK_SKIP_FILE="$BATS_TEST_TMPDIR/why" run "$SCRIPTS/check-engine-viewer.sh"
  [ "$status" -eq 0 ]
  grep -q "no web build" "$BATS_TEST_TMPDIR/why"
}
