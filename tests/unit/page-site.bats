#!/usr/bin/env bats

load helpers

setup() {
  use_temp_root
  # shellcheck source=../../scripts/lib.sh
  source "$SCRIPTS/lib.sh"
  # shellcheck source=../../scripts/page-site.sh
  source "$SCRIPTS/page-site.sh"
  SITE="$BATS_TEST_TMPDIR/site"
}

@test "a test site links the tests, the pages, the renderer packages named and the content" {
  link_test_site "$SITE" scene webgl2
  [ "$(readlink "$SITE/tests")" = "$PAGE_SITE_REPO/tests" ]
  [ "$(readlink "$SITE/pages")" = "$PAGE_SITE_REPO/pages" ]
  [ "$(readlink "$SITE/renderer/ts/webgl2/dist")" = "$PAGE_SITE_REPO/renderer/ts/webgl2/dist" ]
  [ "$(ls "$SITE/renderer/ts")" = "$(printf 'scene\nwebgl2')" ]
  [ "$(readlink "$SITE/content/pool")" = "$BAR_WEB_ROOT/data/content/pool" ]
}

@test "a test site is never made over an existing folder" {
  mkdir "$SITE"
  run link_test_site "$SITE" scene
  [ "$status" -ne 0 ]
  [[ "$output" == *"exists already"* ]]
}

@test "a report's pictures are written under their names" {
  local png
  png=$(printf 'picture' | base64)
  jq -n --arg png "data:image/png;base64,$png" '{shots: [{name: "a", png: $png}]}' >"$BATS_TEST_TMPDIR/report.json"
  save_report_pngs "$BATS_TEST_TMPDIR/report.json" "$BATS_TEST_TMPDIR" '.shots[] | [.name, .png]'
  [ "$(cat "$BATS_TEST_TMPDIR/a.png")" = picture ]
}
