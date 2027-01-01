#!/usr/bin/env bats

load helpers

# Which steps an edit runs: the stamped steps whose inputs hold the path (check.sh --affected),
# for an edit of a file that is there.

setup() {
  use_temp_root
  export CHECK_STAMP_DIR="$BATS_TEST_TMPDIR/stamps"
}

affected() {
  run "$SCRIPTS/check.sh" --affected "$1"
  [ "$status" -eq 0 ]
  echo "$output"
}

ALL_NODE="node tests/browser, node tools/bar-net, node tools/model-levels, node tools/replay"
RENDERER_NODE="node renderer/ts/assets, node renderer/ts/scene, node renderer/ts/shader-gen, node renderer/ts/stream, node renderer/ts/webgl2, node renderer/ts/webgpu"

@test "steps by their paths" {
  while IFS='|' read -r path steps; do
    [ "$(affected "$path")" = "$path: $steps" ] || { echo "$path: got $(affected "$path")"; false; }
  done <<EOF2
docs/testing.md|node interface, $ALL_NODE
scripts/lib.sh|shellcheck, $ALL_NODE, headless browser, conformance, engine viewer, built site, unit tests
tests/unit/check-stamps.bats|shellcheck, $ALL_NODE, unit tests
pages/landing/cards.mjs|node pages, $ALL_NODE, headless browser, built site, unit tests
pages/player/viewer/session.mjs|node pages, $ALL_NODE, headless browser, conformance, engine viewer, built site, unit tests
pages/player/ui/gear-menu.mjs|node pages, $ALL_NODE, headless browser, built site, unit tests
pages/player/watch/watch.mjs|node pages, $ALL_NODE, headless browser, built site, unit tests
pages/player/viewer/options.test.mjs|node pages, $ALL_NODE, unit tests
tests/browser/headless/helpers.ts|$ALL_NODE, headless browser, unit tests
tests/browser/headless/canvas.test.ts|$ALL_NODE, headless browser, unit tests
tools/replay/src/index/list.ts|node pages, $ALL_NODE, headless browser, engine viewer, unit tests
renderer/ts/webgpu/src/a.ts|node interface, node pages, $RENDERER_NODE, $ALL_NODE, headless browser, conformance, engine viewer, built site, unit tests
engine/render-interface/RenderInterfaceBlock.cpp|node interface, node pages, $ALL_NODE, engine surface, engine unit tests, engine viewer, built site, engine builds, unit tests
engine/recoil/spring/SpringUnits.cpp|node interface, node pages, $ALL_NODE, engine surface, engine viewer, built site, engine builds, unit tests
tools/engine-surface/src/walk.rs|$ALL_NODE, engine surface, unit tests
EOF2
}
