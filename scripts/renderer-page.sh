#!/usr/bin/env bash
# Draws with the renderer in a page, no engine, via browser-test.sh. Game models are read
# from $BAR_WEB_ROOT/data/content: BAR's assets are never stored with tests.
#
# Usage: scripts/renderer-page.sh PAGE [options]
#   stream, watch, textures, decode --recording DIR [--store DIR] [--smf FILE] [--dumps DIR]
#       play a recording (`replay encode`) on that page. --store: the map's files by hash,
#       --smf: the map's .smf for its minimap, --dumps: engine blocks at single frames (`replay dump`)
#   conformance [--dump NAME] [--update] [--phone DIR]
#       a fixture dump (tests/fixtures/conformance/NAME.*, default cbb8) against the goldens;
#       --update writes the frames drawn as the new goldens
#   dump-view --dump PREFIX [--before PREFIX]... [--game NAME] [--map ARCHIVE] [--phone DIR]
#             [--overlay DIR]
#       a viewer capture (PREFIX.{block,minimap}.gz) from cameras set with --param shot=...;
#       --before names earlier captures (oldest first) that lay the smoke trails;
#       --overlay: files read in place of the game's, at the game's paths (DIR/objects3d/units/x.s3o)
#   webgl2 [--dump NAME | --prefix PREFIX [--map ARCHIVE] [--game NAME]]
#       a dump drawn by the WebGPU and the WebGL2 backend, compared, with frame times
#   Every page takes:
#   --param K=V       a page parameter (repeatable; see the page's .mjs)
#   --host            Chrome on the host (under the host-browser lock), not headless
#   --cpu-throttle N, --heap, --heap-owners, --alloc MODE, --gesture, --no-isolation, --debug
#                     as browser-test.sh takes them
#   --timeout S       seconds the page may take
#   --out DIR         a new directory for the report and pictures (default: dated, under runs/)
#   --map ARCHIVE     the map's .sd7 (default for a fixture: the one its NAME.json names)
#   --phone DIR       a phone texture set, for --param textures=astc|etc2
#   BROWSER_TEST      the browser runner (tests replace it)

set -euo pipefail
source "$(dirname "$0")/lib.sh"
source "$(dirname "$0")/page-site.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURES=tests/fixtures/conformance
STREAM_PAGES=" stream watch textures decode "
# The options each page takes besides those every page takes.
declare -A TAKES=(
  [stream]="--recording --store --smf --dumps"
  [conformance]="--dump --update --phone"
  [dump-view]="--dump --before --game --map --phone --overlay"
  [webgl2]="--dump --prefix --map --game"
)
declare -A TIMEOUTS=([stream]=600 [conformance]=300 [dump-view]=600 [webgl2]=900)

PAGE=
KIND=
RECORDING=
STORE=
SMF=
DUMPS=
DUMP=
PREFIX=
BEFORE=()
GAME="Beyond All Reason test-32071-e1cbffe"
MAP=
PHONE=
OVERLAY=
UPDATE=0
TIMEOUT=
OUT=
PARAMS=()
WHERE=--headless
TEST_ARGS=()

usage() {
  die "usage: $0 stream|watch|textures|decode|conformance|dump-view|webgl2 [options] (see the header)"
}

kind_of() {
  if [[ $STREAM_PAGES == *" $1 "* ]]; then echo stream; else echo "$1"; fi
}

takes() {
  [[ " ${TAKES[$KIND]} " == *" $1 "* ]] || die "$PAGE does not take $1"
}

parse_args() {
  (($# > 0)) || usage
  PAGE=$1
  KIND=$(kind_of "$PAGE")
  [[ -n ${TAKES[$KIND]:-} ]] || usage
  shift
  while (($# > 0)); do
    case $1 in
      --host) WHERE=; shift ;;
      --param) PARAMS+=("$(option_value "$@")"); shift 2 ;;
      --timeout) TIMEOUT=$(option_value "$@"); shift 2 ;;
      --out) OUT=$(option_value "$@"); shift 2 ;;
      --no-isolation | --debug | --heap | --heap-owners | --gesture) TEST_ARGS+=("$1"); shift ;;
      --cpu-throttle | --alloc) TEST_ARGS+=("$1" "$(option_value "$@")"); shift 2 ;;
      --update) takes "$1"; UPDATE=1; shift ;;
      --*) takes "$1"; page_option "$1" "$(option_value "$@")"; shift 2 ;;
      *) usage ;;
    esac
  done
  check_args
}

page_option() {
  case $1 in
    --recording) RECORDING=$2 ;;
    --store) STORE=$2 ;;
    --smf) SMF=$2 ;;
    --dumps) DUMPS=$2 ;;
    --dump) DUMP=$2 ;;
    --prefix) PREFIX=$2 ;;
    --before) BEFORE+=("$2") ;;
    --game) GAME=$2 ;;
    --map) MAP=$2 ;;
    --phone) PHONE=$2 ;;
    --overlay) OVERLAY=$2 ;;
  esac
}

check_args() {
  local param before
  case $KIND in
    stream)
      [[ -f $RECORDING/manifest.json ]] || die "--recording must be a recording's directory (no manifest.json in '$RECORDING')"
      [[ -z $STORE || -d $STORE ]] || die "no such store: $STORE"
      [[ -z $SMF || -f $SMF ]] || die "no such map file: $SMF"
      [[ -z $DUMPS || -d $DUMPS ]] || die "no such dumps directory: $DUMPS"
      ;;
    dump-view)
      PREFIX=$DUMP DUMP=
      [[ -n $PREFIX ]] || die "dump-view needs --dump PREFIX"
      ;;
    *)
      DUMP=${DUMP:-cbb8}
      [[ $DUMP =~ ^[A-Za-z0-9_-]+$ ]] || die "--dump must be a plain name"
      ;;
  esac
  [[ -z $PREFIX || (-f $PREFIX.block.gz && -f $PREFIX.minimap.gz) ]] || die "no dump at $PREFIX.{block,minimap}.gz"
  for before in "${BEFORE[@]}"; do
    [[ -f $before.block.gz ]] || die "no dump at $before.block.gz"
  done
  [[ -z $PHONE || -f $PHONE/phone-textures.json ]] || die "--phone must hold phone-textures.json"
  [[ -z $OVERLAY || -d $OVERLAY ]] || die "no such overlay directory: $OVERLAY"
  for param in "${PARAMS[@]}"; do
    [[ $param =~ ^[A-Za-z]+=[A-Za-z0-9_.,:/+-]*$ ]] || die "--param must be KEY=VALUE, not '$param'"
  done
  TIMEOUT=${TIMEOUT:-${TIMEOUTS[$KIND]}}
  [[ -n $OUT ]] || OUT="$(bar_web_root)/runs/$(date +%F)-$PAGE-$(date +%H%M%S)"
}

packages() {
  echo scene webgpu assets webgl2
  [[ $KIND != stream ]] || echo stream
}

# Recording files are cached for good and share names, so each is served under its manifest's hash.
recording_id() {
  sha256sum "$RECORDING/manifest.json" | cut -c1-32
}

map_archive() {
  local map
  if [[ -n $PREFIX || -n $MAP ]]; then
    echo "$MAP"
  elif [[ -n $DUMP ]]; then
    map=$(jq -r '.map // empty' "$REPO/$FIXTURES/$DUMP.json")
    [[ -z $map ]] || echo "$(bar_web_root)/data/content/maps/$map"
  fi
}

# The overlay's files by link, and their list for the page (map-files.mjs).
link_overlay() {
  local site=$1
  mkdir "$site/overlay"
  cp -rs "$(realpath "$OVERLAY")/." "$site/overlay"
  (cd "$OVERLAY" && find -L . -type f -printf '%P\n' | sort) >"$site/overlay/files.txt"
}

assemble_site() {
  local site=$1 map i
  # shellcheck disable=SC2046 # packages prints plain names
  link_test_site "$site" $(packages)
  if [[ $KIND == stream ]]; then
    [[ -z $STORE ]] || ln -s "$(realpath "$STORE")/sha256" "$site/content/sha256"
    mkdir -p "$site/recording"
    ln -s "$(realpath "$RECORDING")" "$site/recording/$(recording_id)"
    write_local_details "$site" "$(recording_id)" "recording/$(recording_id)"
    [[ -z $SMF ]] || ln -s "$(realpath "$SMF")" "$site/map.smf"
    [[ -z $DUMPS ]] || ln -s "$(realpath "$DUMPS")" "$site/dumps"
    return
  fi
  if [[ -n $PREFIX ]]; then
    mkdir -p "$site/dump"
    ln -s "$(realpath "$PREFIX.block.gz")" "$site/dump/frame.block.gz"
    ln -s "$(realpath "$PREFIX.minimap.gz")" "$site/dump/frame.minimap.gz"
    for i in "${!BEFORE[@]}"; do
      ln -s "$(realpath "${BEFORE[$i]}.block.gz")" "$site/dump/before-$i.block.gz"
    done
  fi
  map=$(map_archive)
  [[ -z $map ]] || ln -s "$(extracted_map "$map")" "$site/content/mapfiles"
  [[ -z $PHONE ]] || ln -s "$(realpath "$PHONE")" "$site/phone"
  [[ -z $OVERLAY ]] || link_overlay "$site"
}

page_path() {
  local query param
  case $KIND in
    stream) query=$(stream_query) ;;
    *) query=$(dump_query) ;;
  esac
  for param in "${PARAMS[@]}"; do query+="&${param//+/%2B}"; done
  echo "$(page_folder)/index.html?$query"
}

page_folder() {
  echo "tests/browser/pages/$PAGE"
}

stream_query() {
  local id query
  id=$(recording_id)
  if [[ $PAGE == watch ]]; then
    query="replay=$id" # found by its details file (write_local_details)
  else
    query="rec=/recording/$id/&content=/content/"
  fi
  [[ -z $SMF ]] || query+="&smf=/map.smf"
  [[ -z $DUMPS ]] || query+="&dumps=/dumps"
  echo "$query"
}

dump_query() {
  local query="content=/content"
  if [[ -n $PREFIX ]]; then
    query+="&block=/dump/frame.block.gz&minimap=/dump/frame.minimap.gz"
    query+="&game=$(jq -rn --arg v "$GAME" '$v | @uri')"
  else
    query+="&dump=$DUMP"
  fi
  [[ -z $(map_archive) ]] || query+="&mapfiles=/content/mapfiles"
  [[ -z $PHONE ]] || query+="&phone=/phone/"
  [[ -z $OVERLAY ]] || query+="&overlay=/overlay"
  ((UPDATE == 0)) || query+="&update=1"
  # the host's goldens are a retina screen's, whatever zoom its Chrome is set to
  [[ $KIND != conformance || -n $WHERE ]] || query+="&ratio=2"
  ((${#BEFORE[@]} == 0)) || query+="&trailsfrom=$(before_urls)"
  echo "$query"
}

before_urls() {
  local i urls=()
  for i in "${!BEFORE[@]}"; do urls+=("/dump/before-$i.block.gz"); done
  (IFS=,; echo "${urls[*]}")
}

wants_screenshot() {
  [[ $KIND == stream || " ${PARAMS[*]} " == *" hud=1 "* ]]
}

save_pictures() {
  local passed=$1 report dir
  report=$(find "$OUT/browser" -name '*.json' | head -n 1)
  [[ -n $report ]] || return 0
  case $KIND in
    conformance)
      ((UPDATE == 1 && passed == 1)) || return 0
      dir="$REPO/$FIXTURES/goldens/$(jq -r .result.goldens "$report")"
      mkdir -p "$dir"
      save_report_pngs "$report" "$dir" '.result.views[] | [.name, .png]'
      log "goldens written to $dir"
      ;;
    dump-view)
      # shellcheck disable=SC2016 # a jq filter
      save_report_pngs "$report" "$OUT/browser" '.result.shots // [] | .[] | (select(.png) | [.name, .png]),
        (.name as $shot | .tries // [] | .[] | select(.png) | ["\($shot)-\(.on)", .png])'
      ;;
    webgl2)
      save_report_pngs "$report" "$OUT/browser" '.result.views // [] | .[] |
        (select(.webgpuPng) | ["\(.name)-webgpu", .webgpuPng]),
        (select(.webgl2Png) | ["\(.name)-webgl2", .webgl2Png]),
        (select(.png) | ["\(.name)-webgl2", .png])'
      ;;
  esac
}

main() {
  parse_args "$@"
  # shellcheck disable=SC2046 # packages prints plain names
  build_renderer_packages $(packages)
  assemble_site "$OUT/site"
  local args=("${TEST_ARGS[@]}" --dir "$OUT/site" --page "$(page_path)" --timeout "$TIMEOUT" --out "$OUT/browser")
  [[ -z $WHERE ]] || args=("$WHERE" "${args[@]}")
  ! wants_screenshot || args+=(--screenshot)
  local code=0
  "${BROWSER_TEST:-$REPO/scripts/browser-test.sh}" "${args[@]}" || code=$?
  save_pictures $((code == 0))
  return "$code"
}

main "$@"
