#!/usr/bin/env bats

load helpers

# renderer-page.sh with npm and the browser runner replaced: the site it assembles and the page
# it opens.
setup() {
  use_temp_root
  OUT="$BATS_TEST_TMPDIR/out"
  CALLS="$BATS_TEST_TMPDIR/browser-test.args"
  make_executable "$BATS_TEST_TMPDIR/bin/npm" <<<"true"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  # The runner records its arguments and writes a report with one picture; FAKE_STATUS is its exit.
  export BROWSER_TEST="$BATS_TEST_TMPDIR/browser-test"
  make_executable "$BROWSER_TEST" <<EOF
echo "\$*" >'$CALLS'
while ((\$# > 0)); do [[ \$1 != --out ]] || out=\$2; shift; done
mkdir -p "\$out"
png="data:image/png;base64,\$(printf picture | base64)"
jq -n --arg png "\$png" '{result: {shots: [{name: "a", png: \$png}], views: [{name: "v", webgpuPng: \$png}]}}' >"\$out/report.json"
exit \${FAKE_STATUS:-0}
EOF
  # The fixture's map, already extracted.
  mkdir -p "$BAR_WEB_ROOT/data/content/maps" "$BAR_WEB_ROOT/cache/maps/isidis_crack_1.1.sd7"
  touch "$BAR_WEB_ROOT/data/content/maps/isidis_crack_1.1.sd7" "$BAR_WEB_ROOT/cache/maps/isidis_crack_1.1.sd7/files.txt"
}

page() {
  run "$SCRIPTS/renderer-page.sh" "$@" --out "$OUT"
}

# The page address the runner was given.
opened() {
  sed -E 's/.*--page ([^ ]+).*/\1/' "$CALLS"
}

# A capture at $1: PREFIX.block.gz and PREFIX.minimap.gz.
capture() {
  touch "$1.block.gz" "$1.minimap.gz"
}

@test "the stream page serves the recording under its manifest's hash" {
  mkdir -p "$BATS_TEST_TMPDIR/rec"
  echo '{}' >"$BATS_TEST_TMPDIR/rec/manifest.json"
  page stream --recording "$BATS_TEST_TMPDIR/rec" --param views=1
  [ "$status" -eq 0 ]
  id=$(sha256sum "$BATS_TEST_TMPDIR/rec/manifest.json" | cut -c1-32)
  [ "$(opened)" = "tests/browser/pages/stream/index.html?rec=/recording/$id/&content=/content/&views=1" ]
  [ "$(readlink "$OUT/site/recording/$id")" = "$BATS_TEST_TMPDIR/rec" ]
  [ -d "$OUT/site/renderer/ts/stream" ]
  [[ $(cat "$CALLS") == "--headless "*"--timeout 600 "*"--screenshot" ]]
}

@test "the stream pages need a recording" {
  page decode --recording "$BATS_TEST_TMPDIR/none"
  [ "$status" -ne 0 ]
  [[ $output == *"--recording must be a recording's directory"* ]]
}

@test "conformance draws the fixture with its map's files" {
  page conformance --host --heap
  [ "$status" -eq 0 ]
  [ "$(opened)" = "tests/browser/pages/conformance/index.html?content=/content&dump=cbb8&mapfiles=/content/mapfiles&ratio=2" ]
  [ "$(readlink "$OUT/site/content/mapfiles")" = "$BAR_WEB_ROOT/cache/maps/isidis_crack_1.1.sd7" ]
  [[ $(cat "$CALLS") == "--heap --dir "*"--timeout 300 "* ]]
}

@test "dump-view links the capture and the earlier ones, and keeps a + in a parameter" {
  capture "$BATS_TEST_TMPDIR/c2"
  capture "$BATS_TEST_TMPDIR/c1"
  page dump-view --dump "$BATS_TEST_TMPDIR/c2" --before "$BATS_TEST_TMPDIR/c1" --param try=a+b
  [ "$status" -eq 0 ]
  [ "$(readlink "$OUT/site/dump/frame.block.gz")" = "$BATS_TEST_TMPDIR/c2.block.gz" ]
  [ "$(readlink "$OUT/site/dump/before-0.block.gz")" = "$BATS_TEST_TMPDIR/c1.block.gz" ]
  [[ $(opened) == *"&game=Beyond%20All%20Reason%20test-32071-e1cbffe"*"&trailsfrom=/dump/before-0.block.gz&try=a%2Bb" ]]
}

@test "dump-view serves an overlay's files with their list" {
  capture "$BATS_TEST_TMPDIR/c"
  mkdir -p "$BATS_TEST_TMPDIR/new/objects3d/units"
  echo tank >"$BATS_TEST_TMPDIR/new/objects3d/units/tank.s3o"
  page dump-view --dump "$BATS_TEST_TMPDIR/c" --overlay "$BATS_TEST_TMPDIR/new"
  [ "$status" -eq 0 ]
  [ "$(cat "$OUT/site/overlay/files.txt")" = objects3d/units/tank.s3o ]
  [ "$(cat "$OUT/site/overlay/objects3d/units/tank.s3o")" = tank ]
  [[ $(opened) == *"&overlay=/overlay" ]]
}

@test "dump-view saves its pictures also when the page fails" {
  capture "$BATS_TEST_TMPDIR/c"
  FAKE_STATUS=3 page dump-view --dump "$BATS_TEST_TMPDIR/c"
  [ "$status" -eq 3 ]
  [ "$(cat "$OUT/browser/a.png")" = picture ]
}

@test "webgl2 draws a capture with its map and saves each backend's picture" {
  capture "$BATS_TEST_TMPDIR/c"
  page webgl2 --prefix "$BATS_TEST_TMPDIR/c" --map "$BAR_WEB_ROOT/data/content/maps/isidis_crack_1.1.sd7"
  [ "$status" -eq 0 ]
  [[ $(opened) == "tests/browser/pages/webgl2/index.html?content=/content&block=/dump/frame.block.gz"*"&mapfiles=/content/mapfiles" ]]
  [ "$(cat "$OUT/browser/v-webgpu.png")" = picture ]
}

@test "a page refuses the options it does not take" {
  page webgl2 --update
  [ "$status" -ne 0 ]
  [[ $output == *"webgl2 does not take --update"* ]]
}

@test "an unknown page is refused" {
  run "$SCRIPTS/renderer-page.sh" nothing
  [ "$status" -ne 0 ]
  [[ $output == *usage* ]]
}
