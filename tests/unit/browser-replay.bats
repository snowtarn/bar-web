#!/usr/bin/env bats

load helpers

# A fake web build with its source tree, content, emsdk strip tool and replay.
setup() {
  use_temp_root
  SRC="$BATS_TEST_TMPDIR/src" BUILD="$BATS_TEST_TMPDIR/build" OUT="$BATS_TEST_TMPDIR/out"
  export WASM_BUILD_DIR=$BUILD
  local content="$BAR_WEB_ROOT/data/content"
  mkdir -p "$SRC/cont/fonts" "$BUILD/base" "$BUILD/AI/Skirmish/NullAI/0.1" \
    "$content/pool/ab" "$content/packages" "$content/rapid/repo" "$content/maps" "$BAR_WEB_ROOT/data/replays"
  echo 2026.09.03 >"$BUILD/VERSION"
  echo "CMAKE_HOME_DIRECTORY:INTERNAL=$SRC" >"$BUILD/CMakeCache.txt"
  echo "async function createSpringHeadless() {}" >"$BUILD/spring-headless.js"
  echo wasm >"$BUILD/spring-headless.wasm"
  printf 'SpringData = %s:%s/cont\nFontFile = %s/cont/fonts/f.otf\n' "$BUILD" "$SRC" "$SRC" >"$BUILD/springsettings.cfg"
  touch "$SRC/cont/fonts/f.otf" "$BUILD/base/springcontent.sdz" "$BUILD/AI/Skirmish/NullAI/0.1/AIInfo.lua" \
    "$BUILD/AI/cmake_install.cmake" "$content/pool/ab/cd.gz" "$content/packages/p.sdp" \
    "$content/rapid/repo/versions.gz" "$content/maps/isidis_crack_1.1.sd7" "$content/maps/other.sd7"
  make_executable "$BAR_WEB_ROOT/cache/emsdk/7.0.1/upstream/bin/llvm-strip" <<<"cp \"\$4\" \"\$3\""
  REPLAY="$BATS_TEST_TMPDIR/a replay.sdfz"
  write_demo "Isidis crack 1.1" "$REPLAY"
  # npm only records what it was asked (the viewer's bundles are built with it)
  NPM_LOG="$BATS_TEST_TMPDIR/npm.log"
  make_executable "$BATS_TEST_TMPDIR/bin/npm" <<<"echo \"\$*\" >>'$NPM_LOG'"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
}

# write_demo <map> <path>: a gzipped demo with only a header and a start script.
write_demo() {
  python3 - "$1" "$2" <<'PY'
import gzip, struct, sys
script = f"[game]\n{{\n\tmapname={sys.argv[1]};\n}}\n".encode()
header = bytearray(352)
struct.pack_into("<i", header, 20, 352)
struct.pack_into("<ii", header, 304, len(script), 0)
open(sys.argv[2], "wb").write(gzip.compress(bytes(header) + script))
PY
}

site_only() {
  run "$SCRIPTS/browser-replay.sh" --site-only "$@" "$REPLAY" "$OUT"
  [ "$status" -eq 0 ]
}

skirmish_site_only() {
  run "$SCRIPTS/browser-replay.sh" --site-only --skirmish "$@" "$OUT"
}

link_site_only() {
  run "$SCRIPTS/browser-replay.sh" --site-only "$@" "$OUT"
  [ "$status" -eq 0 ]
}

manifest() {
  jq -c "$1" "$OUT/site/manifest.json"
}

@test "mounts the build, cont, the game with the replay's map only, and the replay" {
  site_only
  [ "$(manifest '.mounts | map_values(map(.path))')" = \
    '{"/cont":["fonts/f.otf"],"/content":["packages/p.sdp","rapid/repo/versions.gz","maps/isidis_crack_1.1.sd7","pool/ab/cd.gz"],"/demo":["a replay.sdfz"],"/engine":["base/springcontent.sdz","AI/Skirmish/NullAI/0.1/AIInfo.lua","springsettings.cfg"]}' ]
  [ "$(manifest '.mounts["/engine"][0] | [.url, .size]')" = '["/build/base/springcontent.sdz",0]' ]
  [ "$(manifest '.demoFile')" = '"/demo/a replay.sdfz"' ]
}

@test "every served URL exists in the site" {
  site_only
  local url
  while read -r url; do
    [ -f "$OUT/site$url" ]
  done < <(jq -r '.mounts[][].url' "$OUT/site/manifest.json")
}

@test "the build's settings point at the mounts" {
  site_only
  [ "$(cat "$OUT/site/build/springsettings.cfg")" = $'SpringData = /engine:/cont\nFontFile = /cont/fonts/f.otf' ]
}

@test "passes speed and settings to the page, over the reduced settings" {
  site_only --speed 50 --setting UseLuaMemPools=1 --setting X=2
  [ "$(manifest '[.speed, .settings]')" = \
    '[50,{"UseLuaMemPools":"1","TextureMemPoolSize":"0","VFSCacheArchiveFiles":"0","X":"2"}]' ]
}

@test "runs with the reduced memory settings by default" {
  site_only
  [ "$(manifest '.settings')" = '{"UseLuaMemPools":"0","TextureMemPoolSize":"0","VFSCacheArchiveFiles":"0"}' ]
}

@test "--engine-defaults leaves the engine's own settings, and tells the viewer" {
  site_only --engine-defaults --setting X=2
  [ "$(manifest '.settings')" = '{"X":"2"}' ]
  rm -rf "$OUT"
  site_only --engine-defaults --viewer --view draw=0
  [ "$(manifest '.settings')" = '{}' ]
  [[ "$output" == *"page: tests/browser/pages/viewer/index.html?manifest=/manifest.json&draw=0&settings=engine&sync=1"* ]]
}

@test "the script's reduced settings are the viewer's" {
  local page
  page=$(sed -n '/REDUCED_SETTINGS = Object.freeze/,/});/p' "$SCRIPTS/../pages/player/replay/engine-fs.mjs" |
    sed -n 's/^ *\([A-Za-z]*\): "\([^"]*\)",$/\1=\2/p' | paste -sd' ')
  [ "$page" = "UseLuaMemPools=0 TextureMemPoolSize=0 VFSCacheArchiveFiles=0" ]
  grep -q "^REDUCED_SETTINGS=($page)$" "$SCRIPTS/browser-replay.sh"
}

@test "reads in 1 MiB blocks by default, or not at all with 0" {
  site_only
  [ "$(manifest '.blockCache')" = '{"blockSize":1048576,"maxBlocks":64,"bundle":true}' ]
  rm -rf "$OUT"
  site_only --no-bundle
  [ "$(manifest '.blockCache.bundle')" = 'false' ]
  rm -rf "$OUT"
  site_only --block-cache 4096
  [ "$(manifest '.blockCache.maxBlocks')" = '16' ]
  rm -rf "$OUT"
  site_only --block-cache 0
  [ "$(manifest '.blockCache')" = 'null' ]
}

@test "expected.json names the replay's map and end" {
  site_only
  [ "$(jq -c '[.map, .lastFrame]' "$OUT/site/expected.json")" = '["Isidis crack 1.1",0]' ]
}

@test "fails when the replay's map is not in the content" {
  write_demo "Unknown Map" "$REPLAY"
  run "$SCRIPTS/browser-replay.sh" --site-only "$REPLAY" "$OUT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"no maps/unknown_map.sd7"* ]]
}

@test "the manifest carries the build's engine version" {
  site_only
  [ "$(manifest '.engineVersion')" = '"2026.09.03"' ]
}

@test "with --link the manifest lists only the engine's own files" {
  link_site_only --link d2110b6be48b6517a62afeaa948f0925
  [ "$(manifest '.mounts | keys')" = '["/cont","/engine"]' ]
  [ "$(manifest '[.engineVersion, .expected, .demoFile]')" = '["2026.09.03",null,null]' ]
}

@test "the site's content has a BAR data folder's layout" {
  link_site_only --link d2110b6be48b6517a62afeaa948f0925
  [ "$(readlink "$OUT/site/content/demos")" = "$BAR_WEB_ROOT/data/replays" ]
  [ -f "$OUT/site/content/pool/ab/cd.gz" ]
  [ -f "$OUT/site/content/maps/other.sd7" ]
}

@test "link options go with --link, a profile with --headless" {
  run "$SCRIPTS/browser-replay.sh" --site-only --pass-through "$REPLAY" "$OUT"
  [[ "$output" == *"--pass-through goes with --link"* ]]
  run "$SCRIPTS/browser-replay.sh" --site-only --link x --reference r "$OUT"
  [[ "$output" == *"--reference goes with a local replay"* ]]
  run "$SCRIPTS/browser-replay.sh" --site-only --profile p "$REPLAY" "$OUT"
  [[ "$output" == *"--profile goes with --headless"* ]]
  run "$SCRIPTS/browser-replay.sh" --site-only --api-answer "$REPLAY" "$REPLAY" "$OUT"
  [[ "$output" == *"--api-answer goes with --link"* ]]
  run "$SCRIPTS/browser-replay.sh" --site-only --link x --source s3 "$OUT"
  [[ "$output" == *"--source must be dev, folder or opfs:<path>"* ]]
}

@test "refuses a build that is not a web build" {
  echo "node build" >"$BUILD/spring-headless.js"
  run "$SCRIPTS/browser-replay.sh" --site-only "$REPLAY" "$OUT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"is not a web build"* ]]
}

@test "serves the replay page by default" {
  site_only
  [[ "$output" == *"page: tests/browser/pages/replay/index.html?manifest=/manifest.json"* ]]
}

@test "--viewer serves the viewer page with its parameters, and links the renderer and asset readers" {
  site_only --viewer --view draw=0 --view stop=measured --view at=500,2000
  [[ "$output" == *"page: tests/browser/pages/viewer/index.html?manifest=/manifest.json&draw=0&stop=measured&at=500,2000&sync=1"* ]]
  [ -L "$OUT/site/renderer/ts/scene/dist" ]
  [ -L "$OUT/site/renderer/ts/webgpu/dist" ]
  [ -L "$OUT/site/renderer/ts/assets/dist" ]
  [ -L "$OUT/site/tests/browser/pages/viewer" ]
}

@test "--view refuses a parameter that is not KEY=VALUE" {
  run "$SCRIPTS/browser-replay.sh" --site-only --view 'x=a&b' "$REPLAY" "$OUT"
  [ "$status" -ne 0 ]
}

@test "--site-only --viewer builds the renderer bundles the site serves" {
  site_only --viewer
  grep -q "renderer/ts/scene run --silent build" "$NPM_LOG"
  grep -q "renderer/ts/webgpu run --silent build" "$NPM_LOG"
  grep -q "renderer/ts/assets run --silent build" "$NPM_LOG"
}

@test "--viewer runs check sync unless --no-sync-check" {
  site_only --viewer --view draw=0
  [[ "$output" == *"tests/browser/pages/viewer/index.html?manifest=/manifest.json&draw=0&sync=1"* ]]
  OUT="$BATS_TEST_TMPDIR/out2"
  site_only --viewer --no-sync-check --view draw=0
  [[ "$output" == *"tests/browser/pages/viewer/index.html?manifest=/manifest.json&draw=0"* ]]
  [[ "$output" != *"sync=1"* ]]
}

@test "--speed with --viewer also asks the viewer for that speed" {
  site_only --viewer --no-sync-check --speed 20 --view draw=0
  [[ "$output" == *"tests/browser/pages/viewer/index.html?manifest=/manifest.json&draw=0&speed=20"* ]]
}

@test "--skirmish serves the skirmish page with no replay, and builds the renderer bundles" {
  link_site_only --skirmish --view speed=20
  [[ "$output" == *"page: pages/player/skirmish/index.html?manifest=/manifest.json&speed=20"* ]]
  [ "$(manifest '.mounts | keys')" = '["/cont","/engine"]' ]
  grep -q "renderer/ts/scene run --silent build" "$NPM_LOG"
}

@test "--skirmish refuses a replay" {
  skirmish_site_only --link x
  [[ "$output" == *"--skirmish plays no replay"* ]]
  skirmish_site_only "$REPLAY"
  [ "$status" -ne 0 ]
}
