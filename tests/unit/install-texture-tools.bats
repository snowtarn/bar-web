#!/usr/bin/env bats

load helpers

# Fake build tools first on PATH; curl fails the test if anything is downloaded.
setup() {
  use_temp_root
  FAKE="$BATS_TEST_TMPDIR/bin"
  make_executable "$FAKE/c++" <<<"exit 0"
  make_executable "$FAKE/ninja" <<<"exit 0"
  make_executable "$FAKE/curl" <<<"echo downloaded; exit 1"
  export PATH="$FAKE:$PATH"
}

with_libpng() {
  make_executable "$FAKE/pkg-config" <<<"exit $1"
}

@test "refuses to start without libpng's headers, before any download" {
  with_libpng 1
  run "$SCRIPTS/install-texture-tools.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"needs libpng's headers"* ]]
  [[ "$output" != *downloaded* ]]
}

@test "starts downloading when the build tools are there" {
  with_libpng 0
  run "$SCRIPTS/install-texture-tools.sh"
  [[ "$output" == *downloaded* ]]
}

@test "prints its directory without checking anything" {
  with_libpng 1
  run "$SCRIPTS/install-texture-tools.sh" --dir
  [ "$status" -eq 0 ]
  [[ "$output" == "$BAR_WEB_ROOT/cache/texture-tools/"* ]]
}
