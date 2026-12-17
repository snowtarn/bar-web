#!/usr/bin/env bash
# Play a replay with the wasm engine inside a web page (nothing drawn) and check
# its sync checksums there: tests/browser/pages/replay/, run by browser-test.sh.
#
# Usage: scripts/browser-replay.sh [options] <replay.sdfz> <out-dir>
#        scripts/browser-replay.sh [options] --link <BAR replay link or id> <out-dir>
#        scripts/browser-replay.sh [options] --skirmish <out-dir>
#   --link L             open the replay as a player would: resolve L through BAR's replay API
#   --api-answer FILE    with --link: the dev server answers the API with FILE (as `replay fetch` caches it)
#   --source S           with --link: dev (default; $BAR_WEB_ROOT/data/content), opfs:<path>
#                        (an OPFS directory read as a BAR folder) or folder (the player's BAR folder)
#   --pass-through       with --link: the dev server fetches missing content from BAR's servers
#   --drop-folder DIR    with --source folder (headless Chromium): drop DIR onto the page as the BAR folder
#   --choose-folder DIR  with --source folder (headless): choose DIR in the page's folder file input
#   --profile DIR        with --headless: keep the browser profile (and OPFS) in DIR
#   --cold               host Chrome: a first visit (site data and HTTP cache cleared)
#   --net-mbit N         limit the page's network to N Mbit/s
#   --net-latency MS     with --net-mbit: the emulated round trip per request (default 0)
#   --request-log FILE   one JSON line per answer of the page server
#   --storage            serve as a storage or CDN does: Brotli for text, cache headers
#   --lean-content       the engine's own images replaced by 1x1 stand-ins (pages/site/lean-content.ts)
#   --port N             port of the page server (default with --profile: 8131)
#   --headless           headless Chromium in the VM (default: Chrome on the host)
#   --browser B          with --headless: chromium (default), firefox or webkit. Simulation only.
#   --speed N            playback speed (default 0: game speed); with --viewer also --view speed=N
#   --setting KEY=VALUE  engine setting for springsettings.cfg (repeatable); overrides REDUCED_SETTINGS
#   --engine-defaults    the engine's own default settings instead of REDUCED_SETTINGS
#   --no-sync-check      with --viewer: run as players do, without the sync check (LuaUI off)
#   --reference FILE     a reference run's checksums.txt[.gz]: also require identical per-frame checksums
#   --content-dir DIR    serve game content from DIR (BAR's data folder layout) instead of data/content
#   --block-cache KIB    read game files in blocks of KIB KiB through a 64 MiB cache
#                        (default 1024; 0: one browser read per engine read)
#   --read-trace         record which files the engine reads to read-trace.json
#                        (pages/player/replay/read-trace.mjs, read-report-cli.mjs)
#   --no-bundle          with the block cache: no single Blob for the game's files (pages/player/replay/bundle.mjs)
#   --timeout S          seconds the page may take (default 1800)
#   --site-only          assemble the site and stop
#   --viewer             draw the replay with the viewer (pages/player/viewer/); screenshot into browser/
#   --skirmish           the skirmish page (pages/player/skirmish/): a game against an AI, no replay.
#                        A kept BARb build (BARB_WASM_BUILD_DIR) is served under barb/ too
#   --view KEY=VALUE     a viewer or skirmish page parameter (repeatable; pages/player/viewer/options.mjs);
#                        pictures and captures go into browser/
#   WASM_BUILD_DIR=...   a web build (default: $BAR_WEB_ROOT/builds/live<version>/wasm64-web)
#   WASM32_BUILD_DIR=... the 32-bit web build, served as build32/ for wasm=32;
#                        BARB_WASM32_BUILD_DIR the same with BARb (barb32/)
#
# <out-dir> must be new or empty. It ends up with:
#   site/            what the page server serves, with manifest.json and expected.json
#   browser/         browser-test.sh's report
#   result.json      the result without the bulky fields
#   checksums.txt.gz, timing.csv.gz, stats.csv, engine.log, profile.csv   as an engine run writes them

set -euo pipefail
source "$(dirname "$0")/lib.sh"
source "$(dirname "$0")/page-site.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
REPLAY_PAGE=tests/browser/pages/replay/index.html
PAGE=$REPLAY_PAGE
VIEWER_PAGE=tests/browser/pages/viewer/index.html
SKIRMISH_PAGE=pages/player/skirmish/index.html
RENDERER_PACKAGES=(scene webgpu assets webgl2)
# The default engine settings of a run (also the viewer's: pages/player/replay/engine-fs.mjs).
REDUCED_SETTINGS=(UseLuaMemPools=0 TextureMemPoolSize=0 VFSCacheArchiveFiles=0)

MODE=host
BROWSER=chromium
SPEED=0
SETTINGS=()
ENGINE_DEFAULTS=0
SYNC_CHECK=1
REFERENCE=
TIMEOUT=1800
BLOCK_KIB=1024
BUNDLE=1
READ_TRACE=0
CONTENT_DIR=
SITE_ONLY=0
LINK=
SOURCE=dev
PASS_THROUGH=0
DROP_FOLDER=
CHOOSE_FOLDER=
API_ANSWER=
PROFILE=
PORT=
LOAD_ARGS=()
LEAN=0
VIEW_PARAMS=()

usage() {
  die "usage: $0 [--headless] [--speed N] [--setting K=V]... [--reference FILE] [--timeout S] [--site-only]" \
    "[--profile DIR] [--port N] <replay.sdfz> <out-dir> | ... --link L [--source S] [--pass-through] <out-dir>"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --headless) MODE=headless; shift ;;
      --browser) BROWSER=${2:-}; shift 2 ;;
      --speed) SPEED=${2:-}; shift 2 ;;
      --setting)
        [[ ${2:-} =~ ^[A-Za-z][A-Za-z0-9_]*=[^=]*$ ]] || die "--setting must be KEY=VALUE"
        SETTINGS+=("$2"); shift 2 ;;
      --engine-defaults) ENGINE_DEFAULTS=1; shift ;;
      --no-sync-check) SYNC_CHECK=0; shift ;;
      --reference) REFERENCE=${2:-}; shift 2 ;;
      --timeout) TIMEOUT=${2:-}; shift 2 ;;
      --no-bundle) BUNDLE=0; shift ;;
      --read-trace) READ_TRACE=1; shift ;;
      --content-dir) CONTENT_DIR=${2:-}; shift 2 ;;
      --block-cache) BLOCK_KIB=${2:-}; shift 2 ;;
      --site-only) SITE_ONLY=1; shift ;;
      --link) LINK=${2:-}; shift 2 ;;
      --source) SOURCE=${2:-}; shift 2 ;;
      --choose-folder) CHOOSE_FOLDER=${2:-}; shift 2 ;;
      --drop-folder) DROP_FOLDER=${2:-}; shift 2 ;;
      --api-answer) API_ANSWER=${2:-}; shift 2 ;;
      --pass-through) PASS_THROUGH=1; shift ;;
      --profile) PROFILE=${2:-}; shift 2 ;;
      --port) PORT=${2:-}; shift 2 ;;
      --lean-content) LEAN=1; shift ;;
      --cold|--storage) LOAD_ARGS+=("$1"); shift ;;
      --net-mbit|--net-latency|--request-log) LOAD_ARGS+=("$1" "${2:-}"); shift 2 ;;
      --viewer) PAGE=$VIEWER_PAGE; shift ;;
      --skirmish) PAGE=$SKIRMISH_PAGE; shift ;;
      --view)
        [[ ${2:-} =~ ^[a-z]+=[A-Za-z0-9.,_-]+$ ]] || die "--view must be KEY=VALUE"
        VIEW_PARAMS+=("$2"); shift 2 ;;
      --*) usage ;;
      *) break ;;
    esac
  done
  [[ $SPEED =~ ^[0-9]+$ ]] || die "--speed must be a non-negative integer"
  [[ $TIMEOUT =~ ^[0-9]+$ ]] || die "--timeout must be a whole number of seconds"
  [[ $BLOCK_KIB =~ ^[0-9]+$ ]] || die "--block-cache must be a whole number of KiB"
  [[ $BROWSER == chromium || $MODE == headless ]] || die "--browser goes with --headless"
  [[ $BROWSER == chromium || $PAGE == "$REPLAY_PAGE" ]] || die "--viewer and --skirmish need chromium (WebGPU)"
  [[ -z $PROFILE || $MODE == headless ]] || die "--profile goes with --headless"
  [[ -z $PROFILE || -n $PORT ]] || PORT=8131 # OPFS is per origin: keep the port with the profile
  [[ -z $PORT || $PORT =~ ^[0-9]+$ ]] || die "--port must be a number"
  [[ -z $CHOOSE_FOLDER || -d $CHOOSE_FOLDER ]] || die "no such folder: $CHOOSE_FOLDER"
  [[ -z $DROP_FOLDER || -d $DROP_FOLDER ]] || die "no such folder: $DROP_FOLDER"
  [[ -z $API_ANSWER || -f $API_ANSWER ]] || die "no such file: $API_ANSWER"
  [[ -z $CONTENT_DIR || -d $CONTENT_DIR ]] || die "no such folder: $CONTENT_DIR"
  if [[ $PAGE == "$SKIRMISH_PAGE" ]]; then
    [[ -z $LINK && -z $REFERENCE && -z $API_ANSWER ]] || die "--skirmish plays no replay"
    (($# == 1)) || usage
    REPLAY='' OUT=$1
  elif [[ -n $LINK ]]; then
    [[ -z $REFERENCE ]] || die "--reference goes with a local replay, not --link"
    [[ $SOURCE == dev || $SOURCE == folder || $SOURCE == opfs:* ]] || die "--source must be dev, folder or opfs:<path>"
    (($# == 1)) || usage
    REPLAY='' OUT=$1
  else
    ((PASS_THROUGH == 0)) || die "--pass-through goes with --link"
    [[ -z $API_ANSWER ]] || die "--api-answer goes with --link"
    (($# == 2)) || usage
    REPLAY=$1 OUT=$2
  fi
}

# "Isidis crack 1.1" -> maps/isidis_crack_1.1.sd7, the name the downloader gives it.
map_file() {
  local name=${1,,}
  echo "maps/${name// /_}.sd7"
}

# Manifest lines "<path>\t<url>\t<size>\t<stamp>" for files under <root>/<sub> matching <pattern>.
list_files() {
  local root=$1 sub=$2 url_base=$3 pattern=${4:-*}
  (cd "$root" && find -L "$sub" -type f -name "$pattern" -printf '%p\t%s\t%T@\n') |
    sed 's|^\./||' | awk -F'\t' -v OFS='\t' -v base="$url_base" '{ print $1, base "/" $1, $2, $2 "-" $3 }'
}

link_content() {
  local site=$1 data sub
  data="$(bar_web_root)/data"
  mkdir -p "$site/content"
  local content=${CONTENT_DIR:-$data/content}
  for sub in pool packages maps rapid; do ln -s "$(realpath "$content")/$sub" "$site/content/$sub"; done
  if [[ -d $content/demos ]]; then # a mirror's folder has its replays
    ln -s "$(realpath "$content")/demos" "$site/content/demos"
  else
    ln -s "$data/replays" "$site/content/demos"
  fi
}

link_site() {
  local site=$1 build=$2 src=$3
  local base=$build/base cont=$src/cont
  mkdir -p "$site/engine/wasm" "$site/widget" "$site/build"
  if ((LEAN == 1)); then
    node "$REPO/pages/site/lean-content.ts" "$cont" "$base" "$site/lean"
    base=$site/lean/base cont=$site/lean/cont
  fi
  ln -s "$REPO/pages" "$site/pages"
  link_renderer "$site" "${RENDERER_PACKAGES[@]}"
  mkdir -p "$site/tests/browser/pages"
  ln -s "$REPO/tests/browser/pages/replay" "$site/tests/browser/pages/replay"
  ln -s "$REPO/tests/browser/pages/viewer" "$site/tests/browser/pages/viewer"
  ln -s "$REPO/engine/wasm/node" "$site/engine/wasm/node"
  ln -s "$REPO/engine/widgets/sync_logger.lua" "$site/widget/sync_logger.lua"
  ln -s "$build/spring-headless.js" "$site/build/spring-headless.js"
  ln -s "$(stripped_wasm "$build")" "$site/build/spring-headless.wasm"
  ln -s "$base" "$site/build/base"
  ln -s "$build/AI" "$site/build/AI"
  ln -s "$build/VERSION" "$site/build/VERSION"
  ln -s "$cont" "$site/cont"
  link_content "$site"
  rewrite_settings "$build" "$src" >"$site/build/springsettings.cfg"
}

link_api_answer() {
  [[ -z $API_ANSWER ]] || {
    mkdir -p "$1/api/replays"
    ln -s "$(realpath "$API_ANSWER")" "$1/api/replays/$(jq -r .id "$API_ANSWER")"
  }
}

link_demo() {
  local site=$1 replay=$2
  mkdir -p "$site/demo"
  ln -s "$replay" "$site/demo/$(basename "$replay")"
}

# The BARb engine under barb/, with manifest-barb.json naming it.
link_barb() {
  local site=$1 build=$2 ai
  mkdir -p "$site/barb"
  ln -s "$build/spring-headless.js" "$site/barb/spring-headless.js"
  ln -s "$(stripped_wasm "$build")" "$site/barb/spring-headless.wasm"
  ln -s "$build/AI" "$site/barb/AI"
  ai=$(list_files "$site/barb" AI /barb '*.lua' | jq -R -s 'split("\n") | map(select(length > 0)
    | split("\t") | {path: .[0], url: .[1], size: (.[2] | tonumber), stamp: .[3]})')
  jq --argjson ai "$ai" '.engine = "/barb/spring-headless.js"
    | .mounts["/engine"] = ([.mounts["/engine"][] | select(.path | startswith("AI/") | not)] + $ai)' \
    "$site/manifest.json" >"$site/manifest-barb.json"
  log "the engine with BARb: $build (manifest-barb.json)"
}

link_wasm32() {
  local site=$1 build=$2 dir=$3 name=$4 manifest
  manifest=$site/$name
  if [[ -z $build ]]; then
    jq 'del(.wasm32)' "$manifest" >"$manifest.new" && mv "$manifest.new" "$manifest"
    return
  fi
  build=$(realpath "$build")
  grep -q '^RECOIL_WASM_ARCH:STRING=wasm32$' "$build/CMakeCache.txt" ||
    die "$build is not a wasm32 build"
  mkdir -p "$site/$dir"
  ln -s "$build/spring-headless.js" "$site/$dir/spring-headless.js"
  ln -s "$(stripped_wasm "$build")" "$site/$dir/spring-headless.wasm"
  jq --arg engine "/$dir/spring-headless.js" '.wasm32 = {engine: $engine}' "$manifest" \
    >"$manifest.new" && mv "$manifest.new" "$manifest"
  log "the 32-bit build: $build ($name's wasm32)"
}

mount_files() {
  local site=$1 mount=$2 map=$3 sub
  case $mount in
    /engine)
      list_files "$site/build" base /build
      list_files "$site/build" AI /build '*.lua'
      list_files "$site/build" springsettings.cfg /build ;;
    /cont) list_files "$site/cont" . /cont ;;
    /content) content_files "$site" "$map" ;;
    /demo) list_files "$site/demo" . /demo ;;
  esac
}

content_files() {
  local site=$1 map=$2 sub
  for sub in packages rapid "$map" pool; do list_files "$site/content" "$sub" /content; done
}

all_files() {
  local site=$1 map=$2 mount
  shift 2
  for mount in "$@"; do
    mount_files "$site" "$mount" "$map" | sed "s|^|$mount\t|"
  done
}

run_settings() {
  ((ENGINE_DEFAULTS == 1)) || printf '%s\n' "${REDUCED_SETTINGS[@]}"
  ((${#SETTINGS[@]} == 0)) || printf '%s\n' "${SETTINGS[@]}"
}

settings_json() {
  local setting
  while read -r setting; do
    jq -n --arg k "${setting%%=*}" --arg v "${setting#*=}" '{($k): $v}'
  done < <(run_settings) | jq -s 'add // {}'
}

# With --link (no map) only the engine's own files; the page finds the rest by the link.
write_manifest() {
  local site=$1 map=$2 replay_name=$3 mounts=(/engine /cont)
  [[ -z $map ]] || mounts+=(/content /demo)
  all_files "$site" "$map" "${mounts[@]}" |
    jq -R -s --argjson settings "$(settings_json)" --argjson speed "$SPEED" \
    --argjson block "$BLOCK_KIB" --argjson bundle "$BUNDLE" --argjson trace "$READ_TRACE" --arg version "$(cat "$site/build/VERSION")" \
    --arg demo "/demo/$replay_name" --argjson link "$([[ -z $map ]] && echo true || echo false)" '
    split("\n") | map(select(length > 0) | split("\t")
      | {mount: .[0], path: .[1], url: .[2], size: (.[3] | tonumber), stamp: .[4]})
    | group_by(.mount) | map({key: .[0].mount, value: map(del(.mount))}) | from_entries
    | {
      engine: "/build/spring-headless.js", engineVersion: $version, dataDir: "/engine", mounts: .,
      links: {pool: "/content/pool", packages: "/content/packages", maps: "/content/maps", rapid: "/content/rapid"},
      demoFile: $demo, speed: $speed, settings: $settings,
      blockCache: (if $block > 0 then {blockSize: ($block * 1024), maxBlocks: ([4, (65536 / $block | floor)] | max), bundle: ($bundle == 1)} else null end),
      widget: "/widget/sync_logger.lua", expected: "/expected.json", dump: true,
      readTrace: ($trace == 1)}
    | if $link then del(.demoFile, .expected) else . end' >"$site/manifest.json"
}

write_expected() {
  local site=$1 replay=$2
  local args=("$replay")
  [[ -z $REFERENCE ]] || args+=(--reference "$(realpath "$REFERENCE")")
  replay_tool expect "${args[@]}" >"$site/expected.json"
}

site_summary() {
  local site=$1
  log "site in $site: $(jq '[.mounts[][]] | length' "$site/manifest.json") files," \
    "$(jq '[.mounts[][].size] | add / 1048576 | floor' "$site/manifest.json") MiB"
}

build_site() {
  local site=$1 build=$2 replay=$3 src map
  src=$(source_dir "$build")
  [[ -d $src/cont ]] || die "no engine source tree with cont/ for $build"
  link_site "$site" "$build" "$src"
  if [[ -z $replay ]]; then
    link_api_answer "$site"
    write_manifest "$site" "" ""
    site_summary "$site"
    return
  fi
  link_demo "$site" "$replay"
  write_expected "$site" "$replay"
  map=$(map_file "$(jq -r .map "$site/expected.json")")
  [[ -f $site/content/$map ]] || die "no $map in $(bar_web_root)/data/content; fetch the replay (replay fetch)"
  write_manifest "$site" "$map" "$(basename "$replay")"
  site_summary "$site"
}

result_field() {
  local report=$1 field=$2 file=$3
  jq -e --arg f "$field" '.result[$f] | type == "string"' "$report" >/dev/null || return 0
  jq -r --arg f "$field" '.result[$f]' "$report" >"$file"
}

collect() {
  local out=$1 report
  report=$(find "$out/browser" -name '*.json' | head -n 1)
  [[ -n $report ]] || return 0
  result_field "$report" checksums "$out/checksums.txt"
  result_field "$report" timing "$out/timing.csv"
  result_field "$report" stats "$out/stats.csv"
  result_field "$report" profile "$out/profile.csv"
  gzip -f "$out/checksums.txt" "$out/timing.csv" 2>/dev/null || true
  jq -r '.result.log // [] | .[]' "$report" >"$out/engine.log"
  jq -e '.result.files.engineReads.readTrace != null' "$report" >/dev/null &&
    jq '.result.files.engineReads.readTrace' "$report" >"$out/read-trace.json"
  save_snapshots "$report" "$out/browser"
  save_capture "$report" "$out/browser"
  jq '.result |= del(.checksums, .timing, .stats, .profile, .log, .files.engineReads.readTrace)
    | del(.result.viewer.snapshots, .result.viewer.milestones[]?.snapshots,
      .result.viewer.captures[]?.blockGz, .result.viewer.captures[]?.minimapGz)' \
    "$report" >"$out/result.json"
}

# The viewer's captures as capture-<label>.{block,minimap}.gz; the first also as
# capture.{block,minimap}.gz, which renderer-page.sh conformance reads.
save_capture() {
  local report=$1 dir=$2 count i frame part
  count=$(jq '.result.viewer.captures // [] | length' "$report")
  for ((i = 0; i < count; i++)); do
    frame=$(jq -r --argjson i "$i" '.result.viewer.captures[$i] | .label // .frame' "$report")
    for part in block minimap; do
      jq -e --argjson i "$i" --arg p "${part}Gz" '.result.viewer.captures[$i][$p] | type == "string"' \
        "$report" >/dev/null || continue
      jq -r --argjson i "$i" --arg p "${part}Gz" '.result.viewer.captures[$i][$p]' "$report" |
        base64 -d >"$dir/capture-$frame.$part.gz"
      ((i > 0)) || cp "$dir/capture-$frame.$part.gz" "$dir/capture.$part.gz"
    done
  done
}

# The viewer's pictures as <name>.png, at-<units>-<name>.png and battle-<frame>-<name>.png.
save_snapshots() {
  # shellcheck disable=SC2016 # a jq filter
  save_report_pngs "$1" "$2" '.result.viewer // {} | (.snapshots // {} | to_entries[] | [.key, .value]),
    (.milestones // [] | .[] | (if .battle then "battle-\(.frame)" else "at-\(.units)" end) as $m
      | .snapshots | to_entries[] | ["\($m)-\(.key)", .value])
    | select(.[1] != null)'
}

cross_check() {
  local out=$1 replay=$2 args=()
  [[ -z $REFERENCE ]] || args+=(--reference "$REFERENCE")
  replay_tool verify "$out" "$replay" "${args[@]}" || true
}

page_path() {
  local param query="manifest=/manifest.json"
  [[ -z $LINK ]] || query+="&replay=$(jq -rn --arg v "$LINK" '$v | @uri')&source=$(jq -rn --arg v "$SOURCE" '$v | @uri')"
  [[ -z $API_ANSWER ]] || query+="&api=/api/replays/"
  for param in "${VIEW_PARAMS[@]}"; do query+="&$param"; done
  [[ $PAGE != "$VIEWER_PAGE" ]] || ((ENGINE_DEFAULTS == 0)) || query+="&settings=engine"
  [[ $PAGE != "$VIEWER_PAGE" ]] || ((SYNC_CHECK == 0)) || query+="&sync=1"
  [[ $PAGE != "$VIEWER_PAGE" ]] || ((SPEED == 0)) || query+="&speed=$SPEED"
  echo "$PAGE?$query"
}

build_renderer() {
  [[ $PAGE != "$REPLAY_PAGE" ]] || return 0
  build_renderer_packages "${RENDERER_PACKAGES[@]}"
}

run_page() {
  local out=$1
  local args=(--dir "$out/site" --page "$(page_path)" --timeout "$TIMEOUT" --out "$out/browser")
  [[ $MODE == host ]] || args=(--headless "${args[@]}")
  [[ $BROWSER == chromium ]] || args+=(--browser "$BROWSER")
  [[ -z $CHOOSE_FOLDER ]] || args+=(--choose-folder "$CHOOSE_FOLDER")
  [[ -z $DROP_FOLDER ]] || args+=(--drop-folder "$DROP_FOLDER")
  [[ -z $PROFILE ]] || args+=(--profile "$PROFILE")
  [[ -z $PORT ]] || args+=(--port "$PORT")
  args+=("${LOAD_ARGS[@]}")
  ((PASS_THROUGH == 0)) || args+=(--pass-through /content/)
  [[ $PAGE == "$REPLAY_PAGE" ]] || args+=(--screenshot)
  "$REPO/scripts/browser-test.sh" "${args[@]}"
}

linked_replay() {
  local out=$1 name
  name=$(jq -r '.result.replayInfo.fileName // empty' "$out/result.json" 2>/dev/null)
  [[ -z $name ]] || echo "$(bar_web_root)/data/replays/$name"
}

main() {
  parse_args "$@"
  local build barb replay='' out code=0
  build=$(web_build_dir)
  [[ -d $build ]] || die "no web build at $build (set WASM_BUILD_DIR; docs/building.md)"
  build=$(realpath "$build")
  out=$(realpath -m "$OUT")
  grep -q createSpringHeadless "$build/spring-headless.js" 2>/dev/null ||
    die "$build is not a web build (WASM_ENV=web scripts/build-wasm.sh)"
  [[ -f $build/VERSION ]] || die "no VERSION in $build (the engine version the page plays)"
  if [[ -n $REPLAY ]]; then
    replay=$(realpath "$REPLAY")
    [[ -f $replay ]] || die "no such replay: $replay"
  fi
  [[ ! -d $out || -z $(ls -A "$out") ]] || die "out-dir is not empty: $out"
  build_site "$out/site" "$build" "$replay"
  link_wasm32 "$out/site" "${WASM32_BUILD_DIR:-}" build32 manifest.json
  barb=$(barb_web_build_dir)
  if [[ $PAGE == "$SKIRMISH_PAGE" && -f $barb/spring-headless.js ]]; then
    link_barb "$out/site" "$(realpath "$barb")"
    link_wasm32 "$out/site" "${BARB_WASM32_BUILD_DIR:-}" barb32 manifest-barb.json
  fi
  log "page: $(page_path)"
  build_renderer
  ((SITE_ONLY == 0)) || return 0
  run_page "$out" || code=$?
  collect "$out"
  [[ -n $replay ]] || replay=$(linked_replay "$out")
  [[ ! -f $out/checksums.txt.gz || ! -f $replay ]] || cross_check "$out" "$replay"
  return "$code"
}

main "$@"
