#!/usr/bin/env bash
# The engine viewer on the 1v1 (cbb8), a step of scripts/check.sh: the wasm engine plays the
# replay in headless Chromium while the viewer draws it, and every sync checksum is checked.
#
# Usage: scripts/check-engine-viewer.sh [out-dir]
#        scripts/check-engine-viewer.sh --inputs
#   out-dir           new or empty (default $BAR_WEB_ROOT/runs/<date>-check-viewer-<time>)
#   --inputs          print what the check runs on besides the repository, for a stamp
#   WASM_BUILD_DIR    the web build (default: the kept one, $BAR_WEB_ROOT/builds/live<version>/wasm64-web)
#   CHECK_MIN_FREE_GB memory the run needs available (default 8); with twice that, the
#                     selection check runs beside the main run, otherwise after it
#   CHECK_FORCE=1     start from empty browser profiles (the page downloads 2 GB)
#   CHECK_SKIP_FILE   when set, the reason for a skip is written there
#   BROWSER_REPLAY    the runner (default scripts/browser-replay.sh; tests replace it)
#   CHECK_SITE        the site check for the selection (default scripts/check-site.sh)
#
# Skips with exit 0 without a web build, the replay, the game content, or enough memory.

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

REPLAY_ID=cbb8086b6cc2a20ac6cf46905768f95d
# 100 seconds in. Plays fast until ten seconds before it, then at game speed. The game pauses
# for the checks (benchpause), so machine load cannot end the game first.
CHECK_FRAME=3000
SPEED_BEFORE=20
# Enough to show both work: the check judges neither.
MEASURE_SECONDS=5
BENCH_FRAMES=60
# Kept browser profiles hold the game's files (OPFS, per origin: hence a fixed port), so a run
# downloads only what changed. One for the run, one for the selection check.
VIEWER_PORT=8139
PROFILES_FOLDER="viewer-check"

# Speed after the checks: the rest is sync checksums, which need no real time.
SPEED_AFTER=20

skip() {
  log "engine viewer check skipped: $*"
  [[ -z ${CHECK_SKIP_FILE:-} ]] || echo "$*" >"$CHECK_SKIP_FILE"
  exit 0
}

available_gb() {
  free -g | awk '/^Mem:/ { print $7 }'
}

profile_dir() {
  echo "$(bar_web_root)/cache/$PROFILES_FOLDER/profile-$1"
}

take_profiles() {
  mkdir -p "$(bar_web_root)/cache/$PROFILES_FOLDER"
  exec 7>"$(bar_web_root)/cache/$PROFILES_FOLDER/lock"
  flock 7
  if [[ ${CHECK_FORCE:-} == 1 ]]; then
    rm -rf "$(profile_dir run)" "$(profile_dir selection)"
  fi
}

default_out() {
  echo "$(bar_web_root)/runs/$(date +%F)-check-viewer-$(date +%H%M%S)"
}

# A large selection must not slow the simulation (check-site.sh --selection).
check_selection() {
  local out=$1
  "${CHECK_SITE:-$SCRIPTS/check-site.sh}" --site "$out/site" --selection 200,box --selection-from "$CHECK_FRAME" \
    --page "pages/player/viewer/index.html?manifest=/manifest.json" \
    --profile "$(profile_dir selection)" --out "$out/selection"
}

inputs() {
  local build replay file
  build=$(web_build_dir)
  for file in VERSION spring-headless.js spring-headless.wasm; do
    [[ ! -f $build/$file ]] || echo "$file $(sha256sum <"$build/$file" | cut -c1-64)"
  done
  replay=$(fetched_replay_file "$REPLAY_ID")
  [[ -z $replay || ! -f $replay ]] || echo "replay $(basename "$replay") $(stat -c %s "$replay")"
}

run_viewer() {
  local build=$1 replay=$2 out=$3
  WASM_BUILD_DIR=$build "${BROWSER_REPLAY:-$SCRIPTS/browser-replay.sh}" --headless --viewer \
    --profile "$(profile_dir run)" --port "$VIEWER_PORT" \
    --view "check=$CHECK_FRAME" --view "before=$SPEED_BEFORE" --view "measure=$MEASURE_SECONDS" \
    --view "bench=$BENCH_FRAMES" --view "benchpause=1" --view "after=$SPEED_AFTER" "$replay" "$out"
}

room_for_both() {
  (($(available_gb) >= 2 * ${CHECK_MIN_FREE_GB:-8}))
}

# Waits until the run has its site and renderer ($out/browser appears). False when it ended first.
wait_for_site() {
  local pid=$1 out=$2
  until [[ -d $out/browser ]]; do
    kill -0 "$pid" 2>/dev/null || return 1
    sleep 1
  done
}

# The selection check plays the run's own site in its own engine, beside the run.
# Its output is printed after the run's.
run_both() {
  local build=$1 replay=$2 out=$3 pid viewer=0 selection=0
  run_viewer "$build" "$replay" "$out" &
  pid=$!
  if wait_for_site "$pid" "$out"; then
    check_selection "$out" >"$out/selection.log" 2>&1 || selection=$?
  fi
  wait "$pid" || viewer=$?
  [[ ! -f $out/selection.log ]] || { log "selection check:"; cat "$out/selection.log"; }
  ((viewer == 0 && selection == 0))
}

main() {
  if [[ ${1:-} == --inputs ]]; then
    inputs
    return
  fi
  (($# <= 1)) || die "usage: $0 [out-dir | --inputs]"
  local build replay out
  build=$(web_build_dir)
  [[ -f $build/spring-headless.js ]] || skip "no web build at $build (set WASM_BUILD_DIR, or link one there: docs/building.md)"
  replay=$(fetched_replay_file "$REPLAY_ID")
  [[ -n $replay && -f $replay ]] || skip "the replay is not here (replay fetch $REPLAY_ID)"
  [[ -d $(bar_web_root)/data/content ]] || skip "no game content in $(bar_web_root)/data/content"
  (($(available_gb) >= ${CHECK_MIN_FREE_GB:-8})) || skip "only $(available_gb) GB of memory available"
  out=${1:-$(default_out)}
  take_profiles
  log "engine viewer: $build on $(basename "$replay"), into $out"
  if room_for_both; then
    run_both "$build" "$replay" "$out"
  else
    run_viewer "$build" "$replay" "$out"
    check_selection "$out"
  fi
}

main "$@"
