#!/usr/bin/env bats

load helpers

# A fake engine tree whose build.sh records its arguments and build slot.
setup() {
  use_temp_root
  export RECOIL_DIR="$BATS_TEST_TMPDIR/recoil"
  make_executable "$RECOIL_DIR/docker-build-v2/build.sh" \
    <<<"echo \"build.sh \$* slot=\$BUILD_SLOT\""
  SHARED="$BAR_WEB_ROOT/cache/ccache/$(uname -m | sed 's/aarch64/arm64/; s/x86_64/amd64/')-linux"
  LINK="$RECOIL_DIR/.cache/ccache-$(basename "$SHARED")"
}

@test "runs upstream build.sh for linux in a build slot, passing cmake flags" {
  run "$SCRIPTS/build-native.sh" -DFOO=ON
  [ "$status" -eq 0 ]
  [[ "$output" == *"build.sh linux -DFOO=ON slot=1"* ]]
}

@test "points the engine's ccache dir at the shared cache" {
  run "$SCRIPTS/build-native.sh"
  [ "$(readlink "$LINK")" = "$SHARED" ]
  [ -d "$SHARED" ]
}

@test "moves an existing engine ccache into the shared cache" {
  mkdir -p "$LINK"
  touch "$LINK/entry"
  run "$SCRIPTS/build-native.sh"
  [ -f "$SHARED/entry" ]
  [ -L "$LINK" ]
}

@test "refuses to merge two caches" {
  mkdir -p "$LINK" "$SHARED"
  run "$SCRIPTS/build-native.sh"
  [ "$status" -ne 0 ]
  [ -d "$LINK" ] && [ ! -L "$LINK" ]
}

@test "BUILD_JOBS limits upstream's parallel jobs" {
  BUILD_JOBS=4 run "$SCRIPTS/build-native.sh" -DFOO=ON
  [[ "$output" == *"build.sh --jobs 4 linux -DFOO=ON"* ]]
}
