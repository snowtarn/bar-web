# Shared setup for the bats unit tests.
# shellcheck shell=bash

# The environment variables the scripts read as overrides. A test starts without them, so that
# the caller's shell (a WASM_BUILD_DIR exported for the engine viewer, say) cannot change a
# result, and sets the ones it exercises itself.
unset BAR_WEB_ROOT BROWSER_REPLAY BROWSER_TEST BUILD_JOBS BUILD_LOCK_DIR BUILD_SLOT_POLL CHECK_ENGINE_VIEWER \
  CHECK_BUILT_SITE CHECK_ENGINE_BUILD CHECK_FORCE CHECK_JOBS CHECK_MIN_FREE_GB CHECK_SITE CHECK_SKIP_FILE CHECK_STAMP_DIR CHECK_WASM_BUILD_DIR \
  CONTENT_DIR EMSDK_VERSION HEAVY_LOCK_FILE ENGINE_PATCHES_DIR NINJA_FLAGS NODE PLAYWRIGHT_BROWSERS_PATH \
  RECOIL_DIR SHADER_TOOLS_DIR TEXTURE_TOOLS_DIR WASM_ARCH WASM_ARCHS WASM_BUILD_DIR WASM_ENV \
  WASM32_BUILD_DIR BARB_WASM_BUILD_DIR BARB_WASM32_BUILD_DIR

export SCRIPTS FIXTURES
SCRIPTS="$(cd "$BATS_TEST_DIRNAME/../../scripts" && pwd)"
FIXTURES="$(cd "$BATS_TEST_DIRNAME/../fixtures" && pwd)"

# Every test gets its own empty workspace root.
use_temp_root() {
  export BAR_WEB_ROOT="$BATS_TEST_TMPDIR/root"
  mkdir -p "$BAR_WEB_ROOT"
}

# A replay as `replay fetch` leaves it: id $1's cached details naming file $2,
# and that file (empty) in data/replays.
fetched_replay() {
  mkdir -p "$BAR_WEB_ROOT/cache/bar-api" "$BAR_WEB_ROOT/data/replays"
  jq -n --arg id "$1" --arg name "$2" '{id: $id, fileName: $name}' >"$BAR_WEB_ROOT/cache/bar-api/$1.json"
  touch "$BAR_WEB_ROOT/data/replays/$2"
}

# Write an executable script at path $1 with the body read from stdin.
make_executable() {
  mkdir -p "$(dirname "$1")"
  { echo '#!/usr/bin/env bash'; cat; } >"$1"
  chmod +x "$1"
}
