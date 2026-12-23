#!/usr/bin/env bash
# The built site before a merge (a step of scripts/check.sh): scripts/build-site.sh's output served
# locally with this repository's engine, against the published data host. The skirmish (also against
# BARb when there is a build with it), the engine replay page and the landing page must pass.
# Cache and browser profile are kept in $BAR_WEB_ROOT/cache/site-check, one run at a time.
#
# Usage: scripts/check-built-site.sh [out-dir]
#        scripts/check-built-site.sh --inputs
#   out-dir            new or empty (default $BAR_WEB_ROOT/runs/<date>-check-built-site-<time>)
#   --inputs           print what the check runs on besides the repository, for a stamp
#   CHECK_SITE_DATA    the published data host (https, ending in /); default: the line in
#                      $BAR_WEB_ROOT/check-site-data
#   CHECK_SITE_REPLAY  the engine page's replay (default: the engine index's first playable one)
#   CHECK_SITE_FRAMES  frames each game plays (default 300)
#   WASM_BUILD_DIR     the web build (default: the kept one for this live version)
#   BARB_WASM_BUILD_DIR  the web build with BARb (default: the kept one beside it)
#   WASM32_BUILD_DIR, BARB_WASM32_BUILD_DIR  their 32-bit builds, which the packages carry under
#                      wasm32/ when built from the same source (default: the kept ones)
#   CHECK_MIN_FREE_GB  memory the run needs available (default 8)
#   CHECK_SKIP_FILE    when set, the reason for a skip is written there
#   CHECK_SITE, PACKAGE_ENGINE  the site check and the packager (tests replace them)
#
# Skips with exit 0 without a web build or data host, or when memory is short.

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
REPO="$(dirname "$SCRIPTS")"
source "$SCRIPTS/lib.sh"
source "$SCRIPTS/stamps.sh"

FRAMES=${CHECK_SITE_FRAMES:-300}
# The pages checked: check-site.sh's page options for each (REPLAY: the engine replay).
declare -A PAGES=(
  # datacheck: range rings and metal values. chatcheck: a chat line comes back.
  # placecheck: the start placed by a click and Ready, which the autoready skips.
  [skirmish]="--skirmish ai=simpleai&placecheck=1&datacheck=1&chatcheck=1&stop=checked"
  [skirmish-phone]="--skirmish ai=simpleai&datacheck=1&chatcheck=1&stop=checked --layout phone"
  [engine-replay]="--engine-replay REPLAY"
  [landing]="--landing"
)
ORDER=(skirmish skirmish-phone engine-replay landing)
# With a build with BARb: a game against BARb's easy profile, so a broken BARb engine
# fails here. barbcheck: BARb gives orders.
# The skirmish pages name their opponent: the kept profile would play the last one chosen.
BARB_PAGE=skirmish-barb
PAGES[$BARB_PAGE]="--skirmish difficulty=easy&barbcheck=1&stop=checked"

skip() {
  log "built site check skipped: $*"
  [[ -z ${CHECK_SKIP_FILE:-} ]] || echo "$*" >"$CHECK_SKIP_FILE"
  exit 0
}

cache_dir() {
  echo "$(bar_web_root)/cache/site-check"
}

data_host() {
  local file
  file="$(bar_web_root)/check-site-data"
  if [[ -n ${CHECK_SITE_DATA:-} ]]; then
    echo "$CHECK_SITE_DATA"
  elif [[ -f $file ]]; then
    head -n 1 "$file"
  fi
}

available_gb() {
  free -g | awk '/^Mem:/ { print $7 }'
}

has_barb_build() {
  local build
  build=$(barb_web_build_dir)
  [[ -f $build/spring-headless.js && -f $build/AI/Skirmish/BARb/stable/AIInfo.lua ]]
}

# The 32-bit web build the package of kind $1 (--barb or none) carries.
wasm32_build_dir() {
  local kept
  kept="$(bar_web_root)/builds/live$(live_version)/wasm32-web"
  if [[ -n $1 ]]; then
    echo "${BARB_WASM32_BUILD_DIR:-$kept-barb}"
  else
    echo "${WASM32_BUILD_DIR:-$kept}"
  fi
}

# Whether the 32-bit build $1 is there and made from the source of the wasm64 build $2,
# as scripts/package-engine.sh demands.
goes_with() {
  [[ -f $1/spring-headless.js && -f $1/CMakeCache.txt && -f $2/CMakeCache.txt ]] &&
    [[ $(source_dir "$1") == "$(source_dir "$2")" ]]
}

build_files() {
  local build=$1 file
  for file in VERSION spring-headless.js spring-headless.wasm; do
    [[ ! -f $build/$file ]] || echo "$file $(sha256sum <"$build/$file" | cut -c1-64)"
  done
}

# The files of web build $1 and of its 32-bit build $2, if that goes with it.
both_build_files() {
  build_files "$1"
  ! goes_with "$2" "$1" || build_files "$2"
}

inputs() {
  both_build_files "$(web_build_dir)" "$(wasm32_build_dir "")"
  if has_barb_build; then
    echo "barb"
    both_build_files "$(barb_web_build_dir)" "$(wasm32_build_dir --barb)"
  fi
  echo "data $(data_host)"
}

tree_hash() {
  local dir=$1 name=${2:-*}
  [[ -d $dir ]] || return 0
  echo "$dir $(cd "$dir" && find . -type f -name "$name" -print0 | sort -z | xargs -0 -r sha256sum | sha256sum | cut -c1-64)"
}

# What scripts/package-engine.sh stores from web build $1, hashed: its stripped wasm, not the build's.
package_inputs() {
  local build=$1 src
  build_files "$build" | grep -v '^spring-headless.wasm ' || true
  if [[ -f $build/spring-headless.wasm ]]; then
    echo "stripped $(sha256sum <"$(stripped_wasm "$build")" | cut -c1-64)"
  fi
  tree_hash "$build/base"
  tree_hash "$build/AI" '*.lua'
  src=$(source_dir "$build" 2>/dev/null) || true
  if [[ -n $src && -f $build/springsettings.cfg ]]; then
    echo "settings $(rewrite_settings "$build" "$src" | sha256sum | cut -c1-64)"
  fi
  [[ -z $src ]] || tree_hash "$src/cont"
}

# Packages a web build once per build and packager (--barb: the build with BARb). Prints its folder.
# The packager's sources are among the engine key's inputs (engine-key.sh --list).
engine_package() {
  local kind=${1:-} key dir build build32 sources hashed wasm32=()
  if [[ -n $kind ]]; then build=$(barb_web_build_dir); else build=$(web_build_dir); fi
  build32=$(wasm32_build_dir "$kind")
  hashed=$(package_inputs "$build")
  if goes_with "$build32" "$build"; then
    wasm32=(--wasm32 "$build32")
    hashed+=$'\n'"wasm32 $(package_inputs "$build32")"
  else
    log "built site: no 32-bit web build of the same source at $build32: the package has no wasm32/"
  fi
  mapfile -t sources < <("$SCRIPTS/engine-key.sh" --list)
  key=$(stamp_key "$REPO" "$kind $hashed" "${sources[@]}")
  dir="$(cache_dir)/engine/${kind:+barb-}${key:0:16}"
  if [[ ! -f $dir/done ]]; then
    rm -rf "$dir"
    mkdir -p "$dir"
    # set -e does not hold in a command substitution: a failed packaging must not mark it done.
    "${PACKAGE_ENGINE:-$SCRIPTS/package-engine.sh}" ${kind:+"$kind"} "${wasm32[@]}" --out "$dir" >&2 || return 1
    touch "$dir/done"
  fi
  find "$dir" -mindepth 2 -maxdepth 2 -name manifest.json -printf '%h\n' | head -n 1
}

first_engine_replay() {
  curl -fsS --connect-timeout 20 --speed-limit 1 --speed-time 30 --user-agent bar-web-check/1 "$1replays/engine.json" |
    jq -r '[.replays[] | select(.playable)][0].id // empty'
}

data_folder() {
  local out=$1 package
  shift
  mkdir -p "$out/data/engine"
  for package in "$@"; do
    ln -sfn "$package" "$out/data/engine/$(basename "$package")"
  done
  echo "$out/data"
}

engine_ids() {
  local package=$1 barb=$2
  echo "--engine-id $(basename "$package")"
  [[ -z $barb ]] || echo "--engine-barb-id $(basename "$barb")"
}

check_page() {
  local out=$1 data=$2 host=$3 name=$4
  shift 4
  log "built site: $name"
  "${CHECK_SITE:-$SCRIPTS/check-site.sh}" --engine-data "$data" --upstream "$host" \
    --upstream-cache "$(cache_dir)/upstream" --profile "$(cache_dir)/profile" \
    --site-build "$out/site-build" "$@" --out "$out/$name"
}

# The engine a page may request: BARb's for the skirmish pages, else the default.
only_engine() {
  [[ $1 == skirmish* ]] && echo barb || echo default
}

run_pages() {
  local out=$1 data=$2 host=$3 replay=$4 ids=() name failed=() options
  read -ra ids <<<"$5"
  for name in "${ORDER[@]}"; do
    read -ra options <<<"${PAGES[$name]/REPLAY/$replay}"
    [[ ${options[0]} == --landing ]] || options+=(--frames "$FRAMES")
    [[ ${ids[*]} != *--engine-barb-id* ]] || options+=(--engine-only "$(only_engine "$name")")
    check_page "$out" "$data" "$host" "$name" "${ids[@]}" "${options[@]}" || failed+=("$name")
  done
  ((${#failed[@]} == 0)) || die "built site: failed: ${failed[*]} (logs under $out)"
  log "built site: every page passed"
}

main() {
  if [[ ${1:-} == --inputs ]]; then
    inputs
    return
  fi
  (($# <= 1)) || die "usage: $0 [out-dir | --inputs]"
  local build host out package barb replay
  build=$(web_build_dir)
  [[ -f $build/spring-headless.js ]] || skip "no web build at $build (set WASM_BUILD_DIR, or link one there: docs/building.md)"
  host=$(data_host)
  [[ -n $host ]] || skip "no data host (set CHECK_SITE_DATA, or write it in $(bar_web_root)/check-site-data)"
  [[ $host =~ ^https://[^/]+/$ ]] || die "the data host must be https and end in /: $host"
  (($(available_gb) >= ${CHECK_MIN_FREE_GB:-8})) || skip "less than ${CHECK_MIN_FREE_GB:-8} GB of memory available"
  out=${1:-"$(bar_web_root)/runs/$(date +%F)-check-built-site-$(date +%H%M%S)"}
  mkdir -p "$out" "$(cache_dir)"
  exec 9>"$(cache_dir)/lock"
  flock 9
  package=$(engine_package)
  [[ -n $package ]] || die "no engine package made from $build"
  barb=
  if has_barb_build; then
    barb=$(engine_package --barb)
    [[ -n $barb ]] || die "no engine package made from $(barb_web_build_dir)"
  else
    log "built site: no web build with BARb at $(barb_web_build_dir): the site has no BARb"
  fi
  [[ -z $barb ]] || ORDER=(skirmish skirmish-phone "$BARB_PAGE" engine-replay landing)
  replay=${CHECK_SITE_REPLAY:-$(first_engine_replay "$host")}
  [[ -n $replay ]] || die "no playable replay in ${host}replays/engine.json"
  local data
  data=$(data_folder "$out" "$package" ${barb:+"$barb"})
  run_pages "$out" "$data" "$host" "$replay" "$(engine_ids "$package" "$barb" | xargs)"
}

main "$@"
