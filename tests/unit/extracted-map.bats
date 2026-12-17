#!/usr/bin/env bats

load helpers

# A fake 7z first on PATH: it either writes one map file into its -o directory or fails.
setup() {
  use_temp_root
  FAKE="$BATS_TEST_TMPDIR/bin"
  export PATH="$FAKE:$PATH"
  ARCHIVE="$BATS_TEST_TMPDIR/some_map.sd7"
  touch "$ARCHIVE"
  CACHE="$BAR_WEB_ROOT/cache/maps/some_map.sd7"
}

fake_7z_extracts() {
  # shellcheck disable=SC2016 # expanded by the fake 7z
  make_executable "$FAKE/7z" <<<'out=${4#-o}; mkdir -p "$out/maps"; touch "$out/maps/some_map.smf"'
}

fake_7z_fails() {
  make_executable "$FAKE/7z" <<<"exit 2"
}

extracted_map() {
  bash -c 'source "$1/lib.sh"; extracted_map "$2"' _ "$SCRIPTS" "$ARCHIVE"
}

@test "extracts once and lists the map's files" {
  fake_7z_extracts
  run extracted_map
  [ "$status" -eq 0 ]
  [ "${lines[-1]}" = "$CACHE" ]
  [ "$(cat "$CACHE/files.txt")" = "maps/some_map.smf" ]
}

@test "a failed extraction fails and keeps nothing" {
  fake_7z_fails
  run extracted_map
  [ "$status" -ne 0 ]
  [[ "$output" == *"could not extract"* ]]
  [ ! -e "$CACHE" ]
  [ -z "$(ls -A "$BAR_WEB_ROOT/cache/maps")" ]
}
