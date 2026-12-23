#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

load helpers

setup() {
  use_temp_root
  export WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build" CHECK_MIN_FREE_GB=0
  export CHECK_SITE_DATA="https://data.example/" CHECK_SITE_REPLAY=r1
  export CALLS="$BATS_TEST_TMPDIR/calls" OUT="$BATS_TEST_TMPDIR/out"
  export CHECK_SITE="$BATS_TEST_TMPDIR/bin/check-site.sh"
  make_executable "$CHECK_SITE" <<'EOF2'
echo "check-site $*" >>"$CALLS"
EOF2
  export PACKAGE_ENGINE="$BATS_TEST_TMPDIR/bin/package-engine.sh"
  make_executable "$PACKAGE_ENGINE" <<'EOF2'
echo "package $*" >>"$CALLS"
out=${*: -1}
id=2026.09.03-i17-0123456789ab
[[ $1 != --barb ]] || id=2026.09.03-i17-barb-0123456789ab
mkdir -p "$out/$id"
touch "$out/$id/manifest.json"
EOF2
  mkdir -p "$WASM_BUILD_DIR"
  touch "$WASM_BUILD_DIR/spring-headless.js"
}

# The options the check gave the page named `name`.
page_call() {
  grep -- "--out $OUT/$1\$" "$CALLS"
}

@test "checks the skirmish start, the engine page and the landing page on the built site" {
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  page_call skirmish | grep -q -- "--skirmish ai=simpleai&placecheck=1&datacheck=1&chatcheck=1&stop=checked --frames 300"
  page_call skirmish-phone | grep -q -- "--skirmish ai=simpleai&datacheck=1&chatcheck=1&stop=checked --layout phone --frames 300"
  page_call engine-replay | grep -q -- "--engine-replay r1 --frames 300"
  page_call landing | grep -q -- "--landing --out"
}

@test "the data folder holds the engine package alone; the rest comes from the data host" {
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  [ -L "$OUT/data/engine/2026.09.03-i17-0123456789ab" ]
  grep -q -- "--engine-data $OUT/data --upstream https://data.example/ --upstream-cache $BAR_WEB_ROOT/cache/site-check/upstream --profile $BAR_WEB_ROOT/cache/site-check/profile" "$CALLS"
}

@test "every page is checked on the same build of the site" {
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  for page in skirmish skirmish-phone engine-replay landing; do
    page_call "$page" | grep -q -- "--site-build $OUT/site-build "
  done
}

# A kept web build with BARb beside the engine's.
barb_build() {
  export BARB_WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build-barb"
  mkdir -p "$BARB_WASM_BUILD_DIR/AI/Skirmish/BARb/stable"
  touch "$BARB_WASM_BUILD_DIR/spring-headless.js" "$BARB_WASM_BUILD_DIR/AI/Skirmish/BARb/stable/AIInfo.lua"
}

@test "without a build with BARb the site has the engine alone" {
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"the site has no BARb"* ]]
  page_call skirmish | grep -q -- "--engine-id 2026.09.03-i17-0123456789ab --skirmish"
  run ! grep -q -- "--engine-barb-id" "$CALLS"
}

@test "with a build with BARb the site has both engines, packaged once each" {
  barb_build
  "$SCRIPTS/check-built-site.sh" "$OUT"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ -L "$OUT/data/engine/2026.09.03-i17-barb-0123456789ab" ]
  [ -L "$OUT/data/engine/2026.09.03-i17-0123456789ab" ]
  page_call skirmish | grep -q -- "--engine-id 2026.09.03-i17-0123456789ab --engine-barb-id 2026.09.03-i17-barb-0123456789ab"
  [ "$(grep -c '^package --barb' "$CALLS")" -eq 1 ]
  [ "$(grep -c '^package --out' "$CALLS")" -eq 1 ]
}

@test "with a build with BARb a skirmish against BARb is checked too" {
  barb_build
  "$SCRIPTS/check-built-site.sh" "$OUT"
  page_call skirmish-barb | grep -q -- "--engine-barb-id .* --skirmish difficulty=easy&barbcheck=1&stop=checked --frames 300"
}

@test "with a build with BARb the play pages may use only it, the others only the default" {
  barb_build
  "$SCRIPTS/check-built-site.sh" "$OUT"
  for page in skirmish skirmish-phone skirmish-barb; do
    page_call "$page" | grep -q -- "--engine-only barb"
  done
  for page in engine-replay landing; do
    page_call "$page" | grep -q -- "--engine-only default"
  done
}

@test "without a build with BARb no skirmish against BARb is checked" {
  "$SCRIPTS/check-built-site.sh" "$OUT"
  run ! grep -q -- "difficulty=\|--engine-only" "$CALLS"
}

@test "packages the engine once per web build" {
  "$SCRIPTS/check-built-site.sh" "$OUT"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(grep -c '^package' "$CALLS")" -eq 1 ]
}

@test "a packaging that failed is made again by the next check" {
  cp "$PACKAGE_ENGINE" "$BATS_TEST_TMPDIR/good"
  make_executable "$PACKAGE_ENGINE" <<'EOF2'
echo "package $*" >>"$CALLS"
exit 1
EOF2
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -ne 0 ]
  cp "$BATS_TEST_TMPDIR/good" "$PACKAGE_ENGINE"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(grep -c '^package' "$CALLS")" -eq 2 ]
}

@test "fails naming the pages that failed, after checking all of them" {
  echo '[[ $* != *--skirmish* ]]' >>"$CHECK_SITE"
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"failed: skirmish"* ]]
  page_call landing
}

@test "skips, saying why, without a web build" {
  rm "$WASM_BUILD_DIR/spring-headless.js"
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped: no web build"* ]]
  [ ! -f "$CALLS" ]
}

@test "skips, saying why, without a data host; reads it from the root's file" {
  unset CHECK_SITE_DATA
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [[ "$output" == *"skipped: no data host"* ]]
  echo "https://data.example/" >"$BAR_WEB_ROOT/check-site-data"
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  grep -q -- "--upstream https://data.example/" "$CALLS"
}

@test "refuses a data host that is not https" {
  CHECK_SITE_DATA=http://data.example/ run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"must be https"* ]]
}

# A build with an engine wasm and its stripped copy (made later, so it is the current one).
stripped_build() {
  echo wasm >"$WASM_BUILD_DIR/spring-headless.wasm"
  mkdir -p "$WASM_BUILD_DIR/stripped"
  sleep 1
  echo stripped >"$WASM_BUILD_DIR/stripped/spring-headless.wasm"
}

package_calls() {
  grep -c '^package --out' "$CALLS" || true
}

@test "the engine package is made again when only the stripped wasm changed" {
  stripped_build
  "$SCRIPTS/check-built-site.sh" "$OUT"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(package_calls)" -eq 1 ]
  echo changed >"$WASM_BUILD_DIR/stripped/spring-headless.wasm"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out3"
  [ "$(package_calls)" -eq 2 ]
}

@test "the engine package is made again when a packaged data file changed" {
  mkdir -p "$WASM_BUILD_DIR/base"
  echo one >"$WASM_BUILD_DIR/base/a.sdz"
  "$SCRIPTS/check-built-site.sh" "$OUT"
  echo two >"$WASM_BUILD_DIR/base/a.sdz"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(package_calls)" -eq 2 ]
}

@test "the engine package is not made again for a file it does not hold" {
  stripped_build
  "$SCRIPTS/check-built-site.sh" "$OUT"
  echo other >"$WASM_BUILD_DIR/spring-headless.wasm"
  sleep 1
  touch "$WASM_BUILD_DIR/stripped/spring-headless.wasm"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(package_calls)" -eq 1 ]
}

# A web build folder $1 made from the source tree $2.
web_build_from() {
  mkdir -p "$1"
  touch "$1/spring-headless.js"
  echo "CMAKE_HOME_DIRECTORY:INTERNAL=$2" >"$1/CMakeCache.txt"
}

# A 64-bit build, and a 32-bit one made from the source tree $1.
both_builds() {
  export WASM32_BUILD_DIR="$BATS_TEST_TMPDIR/build32"
  web_build_from "$WASM_BUILD_DIR" /src
  web_build_from "$WASM32_BUILD_DIR" "$1"
}

@test "the package carries the 32-bit build of the same source" {
  both_builds /src
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  grep -q "^package --wasm32 $WASM32_BUILD_DIR --out " "$CALLS"
}

@test "the BARb package carries the 32-bit build with BARb" {
  barb_build
  export BARB_WASM32_BUILD_DIR="$BATS_TEST_TMPDIR/build32-barb"
  web_build_from "$BARB_WASM_BUILD_DIR" /src
  web_build_from "$BARB_WASM32_BUILD_DIR" /src
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  grep -q "^package --barb --wasm32 $BARB_WASM32_BUILD_DIR --out " "$CALLS"
}

@test "a 32-bit build of another source is left out, saying so" {
  both_builds /other
  run "$SCRIPTS/check-built-site.sh" "$OUT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"the package has no wasm32/"* ]]
  grep -q "^package --out " "$CALLS"
}

@test "a changed 32-bit build makes the package again and changes the check's inputs" {
  both_builds /src
  "$SCRIPTS/check-built-site.sh" "$OUT"
  before=$("$SCRIPTS/check-built-site.sh" --inputs)
  echo changed >"$WASM32_BUILD_DIR/spring-headless.js"
  "$SCRIPTS/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(grep -c '^package ' "$CALLS")" -eq 2 ]
  [ "$("$SCRIPTS/check-built-site.sh" --inputs)" != "$before" ]
}

# A copy of the repository's scripts, with a packager source for them to see change.
copied_repo() {
  repo="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$repo/engine/versions/v1" "$repo/pages/site" "$repo/interface/src/definition"
  cp -r "$SCRIPTS" "$repo/scripts"
  echo v1 >"$repo/engine/default-version.txt"
  echo "export const LIVE_VERSION = 1;" >"$repo/interface/src/definition/version.ts"
  echo one >"$repo/pages/site/zip-rewrite.ts"
  git init -q "$repo"
  git -C "$repo" add -A
}

@test "the engine package is made again when a source the packager imports changed" {
  copied_repo
  "$repo/scripts/check-built-site.sh" "$OUT"
  echo two >"$repo/pages/site/zip-rewrite.ts"
  "$repo/scripts/check-built-site.sh" "$BATS_TEST_TMPDIR/out2"
  [ "$(package_calls)" -eq 2 ]
}
