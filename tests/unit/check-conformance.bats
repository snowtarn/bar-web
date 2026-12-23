#!/usr/bin/env bats

load helpers

# The conformance step of check.sh, with a stand-in for the renderer's page.

setup() {
  use_temp_root
  # shellcheck source=../../scripts/check.sh
  source "$SCRIPTS/check.sh"
  cd "$BATS_TEST_TMPDIR"
  export CHECK_SKIP_FILE="$BATS_TEST_TMPDIR/why"
  mkdir -p scripts tests/fixtures/conformance
  echo '{"map": "a.sd7"}' >tests/fixtures/conformance/cbb8.json
  # shellcheck disable=SC2016 # for the stand-in's shell
  page 'echo "$3" >>drawn'
}

page() {
  printf '#!/usr/bin/env bash\n%s\n' "$1" >scripts/renderer-page.sh
  chmod +x scripts/renderer-page.sh
}

with_map() {
  mkdir -p "$BAR_WEB_ROOT/data/content/maps"
  touch "$BAR_WEB_ROOT/data/content/maps/a.sd7"
}

@test "both renderers draw the views" {
  with_map
  conformance
  [ "$(cat drawn)" = $'renderer=webgpu\nrenderer=webgl2' ]
}

@test "one renderer's failure fails the step, the other is still drawn" {
  with_map
  # shellcheck disable=SC2016 # for the stand-in's shell
  page 'echo "$3" >>drawn; [[ $3 != renderer=webgpu ]]'
  run conformance
  [ "$status" -eq 1 ]
  [ "$(wc -l <drawn)" -eq 2 ]
}

@test "without the map the step says it was not checked" {
  conformance
  grep -q "no map .*a.sd7" "$CHECK_SKIP_FILE"
  [ ! -e drawn ]
}
