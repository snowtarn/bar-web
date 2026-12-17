#!/usr/bin/env bats

load helpers

setup() {
  use_temp_root
  export SHADER_TOOLS_DIR="$BATS_TEST_TMPDIR/tools"
}

@test "prints its directory, named by the pinned versions" {
  run "$SCRIPTS/install-shader-tools.sh" --dir
  [ "$status" -eq 0 ]
  [[ "$output" == "$SHADER_TOOLS_DIR/naga-"*"-glslang-"* ]]
}

@test "does nothing when the tools are in place" {
  dir=$("$SCRIPTS/install-shader-tools.sh" --dir)
  make_executable "$dir/bin/naga" <<<"exit 1"
  make_executable "$dir/bin/glslangValidator" <<<"exit 1"
  run "$SCRIPTS/install-shader-tools.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"already in"* ]]
}
