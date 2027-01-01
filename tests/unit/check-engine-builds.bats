#!/usr/bin/env bats

load helpers

# check.sh's engine builds (engine-builds.sh) in a small checkout with two engine versions,
# with a stand-in for the build command.
OLD=2026.09.03
NEW=2026.11.06

setup() {
  use_temp_root
  export CHECK_STAMP_DIR="$BATS_TEST_TMPDIR/stamps" HEAVY_LOCK_FILE="$BATS_TEST_TMPDIR/heavy.lock"
  export BUILDS="$BATS_TEST_TMPDIR/builds"
  machine_that_builds
  checkout
  # shellcheck source=../../scripts/check.sh
  source "$CHECKOUT/scripts/check.sh"
}

# An engine clone with the upstream commit, and an emsdk.
machine_that_builds() {
  export RECOIL_DIR="$BATS_TEST_TMPDIR/recoil"
  git init -q "$RECOIL_DIR"
  git -C "$RECOIL_DIR" -c user.name=t -c user.email=t@t commit -q --allow-empty -m upstream
  mkdir -p "$BAR_WEB_ROOT/cache/emsdk/7.0.1"
  touch "$BAR_WEB_ROOT/cache/emsdk/7.0.1/emsdk_env.sh"
}

# The check's scripts and two versions' series; the build notes what it is asked to build and
# fails for the version FAILS names.
checkout() {
  local version
  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  mkdir -p "$CHECKOUT/scripts" "$CHECKOUT/interface/src/definition" "$CHECKOUT/engine/barb/$NEW"
  cp "$SCRIPTS"/{check,lib,engine-lib,engine-key,engine-versions,engine-builds,stamps,processes}.sh \
    "$CHECKOUT/scripts/"
  for version in $OLD $NEW; do
    mkdir -p "$CHECKOUT/engine/versions/$version"
    echo "commit $(git -C "$RECOIL_DIR" rev-parse HEAD)" >"$CHECKOUT/engine/versions/$version/upstream.txt"
    echo "tag $version" >>"$CHECKOUT/engine/versions/$version/upstream.txt"
  done
  echo "$OLD" >"$CHECKOUT/engine/default-version.txt"
  echo "export const LIVE_VERSION = 1;" >"$CHECKOUT/interface/src/definition/version.ts"
  touch "$CHECKOUT/engine/barb/$NEW/barb.patch"
  make_executable "$CHECKOUT/scripts/build-site-engine.sh" <<'BUILD'
kind=
[[ $1 != --barb && $1 != --light ]] || kind=" ${1#--}"
echo "$ENGINE_VERSION$kind" >>"$BUILDS"
echo "linking $ENGINE_VERSION"
[[ $ENGINE_VERSION != "${FAILS:-}" ]]
BUILD
  git init -q "$CHECKOUT"
  git -C "$CHECKOUT" add -A
}

# One check's engine builds: BUILDS then lists what was built, FAILED what failed.
check_builds() {
  rm -f "$BUILDS"
  FAILED=() TIMES=()
  engine_builds >"$BATS_TEST_TMPDIR/output" 2>&1
}

built() {
  [[ ! -f $BUILDS ]] || paste -sd, "$BUILDS"
}

change_series() {
  echo "a change" >>"$CHECKOUT/engine/versions/$1/upstream.txt"
}

@test "versions never built are all built, BARb where there is a series" {
  check_builds
  [ "$(built)" = "$OLD,$NEW,$NEW barb" ]
  [ "${#FAILED[@]}" -eq 0 ]
}

@test "each version with a BARb series has its BARb build, not only the last" {
  mkdir "$CHECKOUT/engine/barb/$OLD"
  touch "$CHECKOUT/engine/barb/$OLD/barb.patch"
  check_builds
  [ "$(built)" = "$OLD,$OLD barb,$NEW,$NEW barb" ]
}

@test "a version's light engine is built after the versions, and alone when only its patch changed" {
  mkdir -p "$CHECKOUT/engine/light/$OLD"
  echo a >"$CHECKOUT/engine/light/$OLD/recoil.patch"
  git -C "$CHECKOUT" add -A
  check_builds
  [ "$(built)" = "$OLD,$NEW,$NEW barb,$OLD light" ]
  echo b >"$CHECKOUT/engine/light/$OLD/recoil.patch"
  check_builds
  [ "$(built)" = "$OLD light" ]
}

@test "nothing is built when no key changed" {
  check_builds
  check_builds
  [ -z "$(built)" ]
  [ "${#FAILED[@]}" -eq 0 ]
}

@test "an engine as on the main branch is not built, a changed one is" {
  git -C "$CHECKOUT" add -A
  git -C "$CHECKOUT" -c user.name=t -c user.email=t@t commit -q --allow-empty -m main
  git -C "$CHECKOUT" update-ref refs/remotes/origin/main HEAD
  check_builds
  [ -z "$(built)" ]
  change_series $NEW
  check_builds
  [ "$(built)" = "$OLD,$NEW,$NEW barb" ]
}

@test "a change to a version that is not the default builds only that one" {
  check_builds
  change_series $NEW
  check_builds
  [ "$(built)" = "$NEW,$NEW barb" ]
}

@test "a failed version is named with its log, the others are still built" {
  FAILS=$OLD check_builds
  [ "$(built)" = "$OLD,$NEW,$NEW barb" ]
  [ "${#FAILED[@]}" -eq 1 ]
  [[ ${FAILED[0]} == "engine build $OLD (log: "*".log)" ]]
  local output=${FAILED[0]#*log: }
  grep -qx "linking $OLD" "${output%)}"
  run summary
  [ "$status" -ne 0 ]
}

@test "a failed version is built again, one that passed is not" {
  FAILS=$OLD check_builds
  check_builds
  [ "$(built)" = "$OLD" ]
  [ "${#FAILED[@]}" -eq 0 ]
}

@test "a machine without emsdk builds nothing and says so" {
  rm -r "$BAR_WEB_ROOT/cache/emsdk"
  check_builds
  [ -z "$(built)" ]
  [[ ${TIMES[*]} == *"NOT CHECKED: no emsdk"* ]]
}
