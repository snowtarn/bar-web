#!/usr/bin/env bash
# Upstream's sync test (test/synctest/ in the engine's source) with one engine: 2,000 frames of
# a pinned game and map. Prints the digest over every frame's checksum, which two builds in sync
# have in common.
#
# Usage: scripts/run-synctest.sh <spring-headless> <engine source> <out-dir>
#   spring-headless   the native engine, or scripts/wasm-headless.sh with WASM_BUILD_DIR set
#   engine source     has the start script and names the game and the map
#   out-dir           must not exist yet; gets engine.log and the engine's write-dir, with
#                     every frame's checksum in write-dir/synctest_synchash.json
#   PR_DOWNLOADER     fetches the game and the map into $BAR_WEB_ROOT/data/synctest when they are
#                     not there yet (default: the one beside spring-headless)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

# What the wasm build needs to stay within its memory (docs/engine-port.md); the checksums do
# not depend on it.
SETTINGS="UseLuaMemPools = 0
TextureMemPoolSize = 0
VFSCacheArchiveFiles = 0"

data_dir() {
  echo "$(bar_web_root)/data/synctest"
}

# The game or the map (GAME, MAP) the engine source $1 names in its sync test's workflow.
pinned() {
  local workflow=$1/.github/workflows/synctest.yml value
  value=$(sed -n "s/^  $2: \"\(.*\)\"\$/\1/p" "$workflow")
  [[ -n $value ]] || die "no $2 in $workflow"
  echo "$value"
}

# .fetched lists the pairs that are there.
fetch_content() {
  local downloader=$1 game=$2 map=$3 data
  data=$(data_dir)
  ! grep -qxF "$game / $map" "$data/.fetched" 2>/dev/null || return 0
  log "fetching $game and $map into $data"
  mkdir -p "$data"
  PRD_RAPID_USE_STREAMER=false \
    PRD_RAPID_REPO_MASTER=https://repos-cdn.beyondallreason.dev/repos.gz \
    PRD_HTTP_SEARCH_URL=https://files-cdn.beyondallreason.dev/find \
    "$downloader" --filesystem-writepath "$data" --download-game "$game" --download-map "$map" \
    >"$data/download.log" 2>&1 || die "download failed, see $data/download.log"
  echo "$game / $map" >>"$data/.fetched"
}

prepare() {
  local source=$1 out=$2 game=$3 map=$4 item
  mkdir -p "$out/write-dir"
  for item in pool packages maps; do
    ln -s "$(data_dir)/$item" "$out/write-dir/$item"
  done
  echo "$SETTINGS" >"$out/write-dir/springsettings.cfg"
  sed -e "s/@VERSION@/${game##* }/g" -e "s/@MAPNAME@/$map/g" \
    "$source/test/synctest/synctest-startscript.txt" >"$out/startscript.txt"
}

digest() {
  jq -er .digest "$1/write-dir/synctest_synchash.json" || die "no digest: the test did not end, see $1/engine.log"
}

main() {
  (($# == 3)) || die "usage: $0 <spring-headless> <engine source> <out-dir>"
  local headless source=$2 out game map
  headless=$(realpath "$1")
  out=$(realpath -m "$3")
  [[ ! -e $out ]] || die "$out exists already"
  game=$(pinned "$source" GAME)
  map=$(pinned "$source" MAP)
  fetch_content "${PR_DOWNLOADER:-$(dirname "$headless")/pr-downloader}" "$game" "$map"
  prepare "$source" "$out" "$game" "$map"
  log "sync test with $headless"
  "$headless" --isolation --write-dir "$out/write-dir" --only-local "$out/startscript.txt" \
    >"$out/engine.log" 2>&1 || die "the engine failed, see $out/engine.log"
  digest "$out"
}

main "$@"
