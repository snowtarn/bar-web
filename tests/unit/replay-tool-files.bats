#!/usr/bin/env bats

load helpers

# A repository with the bundle's run-time files and a tool whose cli.ts imports $1 (a module
# source line).
tool_repo() {
  REPO="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$REPO/tools/replay/src/encode" "$REPO/tools/replay/assets" "$REPO/pages/player/data" "$REPO/pages/player/replay" \
    "$REPO/renderer/ts/stream/src" "$REPO/scripts" "$REPO/interface/src/definition" "$REPO/engine/wasm/node" "$REPO/engine/widgets"
  touch "$REPO/LICENSE" "$REPO/tools/replay/assets/font.ttf" "$REPO/tools/replay/package.json" "$REPO/tools/replay/package-lock.json" \
    "$REPO/scripts/install-texture-tools.sh" "$REPO/scripts/lib.sh" "$REPO/scripts/engine-lib.sh" "$REPO/interface/src/definition/version.ts" \
    "$REPO/scripts/wasm-headless.sh" "$REPO/engine/wasm/node/splat-check.mjs" "$REPO/engine/widgets/sync_logger.lua" \
    "$REPO/pages/player/replay/background-plan.mjs" "$REPO/pages/player/replay/prefetch.mjs"
  printf '%s\n' "$1" >"$REPO/tools/replay/src/cli.ts"
}

list_files() {
  run node "$SCRIPTS/replay-tool-files.ts" "$REPO"
}

@test "follows relative imports out of the tool" {
  tool_repo 'import { a } from "../../../renderer/ts/stream/src/a.ts";'
  echo 'export * from "./b.ts";' >"$REPO/renderer/ts/stream/src/a.ts"
  touch "$REPO/renderer/ts/stream/src/b.ts"
  list_files
  [ "$status" -eq 0 ]
  [[ $output == *"renderer/ts/stream/src/a.ts"* ]]
  [[ $output == *"renderer/ts/stream/src/b.ts"* ]]
}

@test "keeps the worker files a module starts" {
  tool_repo 'new Worker(new URL("./encode/worker.ts", import.meta.url));'
  touch "$REPO/tools/replay/src/encode/worker.ts"
  list_files
  [[ $output == *"tools/replay/src/encode/worker.ts"* ]]
}

@test "leaves out tests and packages, keeps the run-time files" {
  tool_repo 'import { gzipSync } from "node:zlib";'
  touch "$REPO/tools/replay/src/cli.test.ts" "$REPO/pages/player/data/rapid.mjs" \
    "$REPO/pages/player/data/rapid.test.mjs"
  list_files
  [ "$status" -eq 0 ]
  [[ $output != *".test."* ]]
  [[ $output != *"node:zlib"* ]]
  [[ $output == *"pages/player/data/rapid.mjs"* ]]
  [[ $output == *"interface/src/definition/version.ts"* ]]
  [[ $output == *"scripts/engine-lib.sh"* ]]
  [[ $output == *"engine/widgets/sync_logger.lua"* ]]
  [[ $output == *"tools/replay/assets/font.ttf"* ]]
}

@test "stops at an import of a missing file" {
  tool_repo 'import { gone } from "./gone.ts";'
  list_files
  [ "$status" -ne 0 ]
  [[ $output == *"imports ./gone.ts, which is missing"* ]]
}

@test "keeps the page modules the operations tool imports, and what they import" {
  tool_repo 'import { gzipSync } from "node:zlib";'
  echo 'import { a } from "./plan-part.mjs";' >"$REPO/pages/player/replay/background-plan.mjs"
  touch "$REPO/pages/player/replay/plan-part.mjs" "$REPO/pages/player/replay/view.mjs"
  list_files
  [ "$status" -eq 0 ]
  [[ $output == *"pages/player/replay/background-plan.mjs"* ]]
  [[ $output == *"pages/player/replay/prefetch.mjs"* ]]
  [[ $output == *"pages/player/replay/plan-part.mjs"* ]]
  [[ $output != *"pages/player/replay/view.mjs"* ]]
}
