#!/usr/bin/env bats

load helpers

# A web build of architecture $2 at $1, configured from source $3, as package-engine.sh reads it.
fake_build() {
  mkdir -p "$1"
  echo "export default function createSpringHeadless() {}" >"$1/spring-headless.js"
  printf 'CMAKE_HOME_DIRECTORY:INTERNAL=%s\nRECOIL_WASM_ARCH:STRING=%s\n' "$3" "$2" >"$1/CMakeCache.txt"
}

setup() {
  use_temp_root
  SOURCE="$BATS_TEST_TMPDIR/source"
  mkdir -p "$SOURCE/cont"
  fake_build "$BATS_TEST_TMPDIR/build64" wasm64 "$SOURCE"
  export WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build64"
}

@test "the package's engine must be a wasm64 build" {
  fake_build "$BATS_TEST_TMPDIR/other" wasm32 "$SOURCE"
  WASM_BUILD_DIR="$BATS_TEST_TMPDIR/other" run "$SCRIPTS/package-engine.sh" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [[ $output == *"is not a wasm64 build"* ]]
}

@test "the 32-bit build it carries must be a wasm32 build" {
  fake_build "$BATS_TEST_TMPDIR/build32" wasm64 "$SOURCE"
  run "$SCRIPTS/package-engine.sh" --wasm32 "$BATS_TEST_TMPDIR/build32" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [[ $output == *"is not a wasm32 build"* ]]
}

@test "the 32-bit build must be of the same engine source" {
  fake_build "$BATS_TEST_TMPDIR/build32" wasm32 "$BATS_TEST_TMPDIR/elsewhere"
  run "$SCRIPTS/package-engine.sh" --wasm32 "$BATS_TEST_TMPDIR/build32" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [[ $output == *"is not built from $SOURCE"* ]]
}
