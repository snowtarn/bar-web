#!/usr/bin/env bats

# shellcheck disable=SC2016 # the stand-ins expand their text

load helpers

# A checkout with the real rehearsal and a stand-in for every script it calls. Upstream is a local
# repository with the release 2026.12.01; our newest series is for 2026.11.06.
setup() {
  use_temp_root
  unset ENGINE_VERSION ENGINE_MIRROR REHEARSAL_DIR MIN_FREE_DISK_GB
  export UPSTREAM="$BATS_TEST_TMPDIR/upstream" CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  WORK="$BATS_TEST_TMPDIR/work"
  upstream_release 2026.12.01
  series 2026.09.03
  series 2026.11.06
  mkdir -p "$CHECKOUT/scripts"
  cp "$SCRIPTS"/{engine-rehearsal,engine-lib,check-disk}.sh "$CHECKOUT/scripts/"
  cp "$SCRIPTS/lib.sh" "$CHECKOUT/scripts/"
  echo 'replay_tool() { echo "IDENTICAL up to frame 2400"; }' >>"$CHECKOUT/scripts/lib.sh"
  stand_in engine-source <<<'mkdir "$1"; cp "$ENGINE_PATCHES_DIR/upstream.txt" "$BATS_TEST_TMPDIR/tried"'
  stand_in build-wasm <<<'mkdir "$WASM_BUILD_DIR"'
  stand_in fetch-native-engine <<<'mkdir "$2"'
  stand_in run-synctest <<<'echo same'
}

upstream_release() {
  git init -q "$UPSTREAM"
  git -C "$UPSTREAM" -c user.name=t -c user.email=t@t commit -q --allow-empty -m release
  git -C "$UPSTREAM" -c user.name=t -c user.email=t@t tag -a "$1" -m "$1"
}

series() {
  mkdir -p "$CHECKOUT/engine/versions/$1"
  printf 'url %s\ntag %s\ncommit 0\n' "$UPSTREAM" "$1" >"$CHECKOUT/engine/versions/$1/upstream.txt"
}

stand_in() {
  make_executable "$CHECKOUT/scripts/$1.sh"
}

rehearse() {
  REHEARSAL_DIR=$WORK MIN_FREE_DISK_GB=0 run "$CHECKOUT/scripts/engine-rehearsal.sh" "$@"
}

@test "a release that works passes every step, and its builds are removed" {
  rehearse 2026.12.01
  [ "$status" -eq 0 ]
  [ "$(grep -cE '^(patches|build|sync|replay) +ok ' <<<"$output")" -eq 4 ]
  [ ! -e "$WORK/source" ]
  [ ! -e "$WORK/build" ]
  [ -f "$WORK/build.log" ]
}

@test "the newest series is tried on the release's commit, and the repository's own stays" {
  local before
  before=$(cat "$CHECKOUT"/engine/versions/*/upstream.txt)
  rehearse 2026.12.01
  [[ $output == *"our 2026.11.06 series on 2026.12.01"* ]]
  grep -qx "tag 2026.12.01" "$BATS_TEST_TMPDIR/tried"
  grep -qx "commit $(git -C "$UPSTREAM" rev-parse HEAD)" "$BATS_TEST_TMPDIR/tried"
  [ "$(cat "$CHECKOUT"/engine/versions/*/upstream.txt)" == "$before" ]
}

@test "ENGINE_VERSION names another series" {
  ENGINE_VERSION=2026.09.03 rehearse 2026.12.01
  [[ $output == *"our 2026.09.03 series on 2026.12.01"* ]]
}

@test "a failed step says why, the later ones are not tried and the build stays" {
  stand_in build-wasm <<<'mkdir "$WASM_BUILD_DIR"; echo "$RECOIL_DIR/Game.cpp:7:1: error: no member"; exit 1'
  rehearse 2026.12.01
  [ "$status" -ne 0 ]
  [[ $output == *"build    FAILED"*" source/Game.cpp:7:1: error: no member"* ]]
  [ "$(grep -c 'not tried' <<<"$output")" -eq 2 ]
  [ -d "$WORK/build" ]
}

@test "a step stops at its first failing command" {
  stand_in fetch-native-engine <<<'echo "error: no such file" >&2; exit 1'
  rehearse 2026.12.01
  [[ $output == *"sync     FAILED"*"no such file"* ]]
  [ ! -e "$WORK/synctest-native" ]
}

@test "digests that differ fail the sync step" {
  stand_in run-synctest <<<'echo "digest of $(basename "$1")"'
  rehearse 2026.12.01
  [ "$status" -ne 0 ]
  [[ $output == *"sync     FAILED"*"digest of wasm-headless.sh, upstream's build has digest of spring-headless"* ]]
}

@test "a release upstream does not have is refused" {
  rehearse 2027.01.01
  [ "$status" -ne 0 ]
  [[ $output == *"has no release 2027.01.01"* ]]
}

@test "a work folder that exists is left alone" {
  mkdir "$WORK"
  rehearse 2026.12.01
  [ "$status" -ne 0 ]
  [[ $output == *"exists already"* ]]
}
