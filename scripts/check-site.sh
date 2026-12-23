#!/usr/bin/env bash
# Serve a site with scripts/serve-site.sh, load a page from it in headless Chromium, and fail on
# any failed request, page error or console error. Sees what a visitor of the exported or
# published files sees. Modes are described in docs/testing.md.
#
# Usage: scripts/check-site.sh --site DIR --page PATH [options]       an exported site
#        scripts/check-site.sh --published ROOT --replay ID [options] a published folder
#        scripts/check-site.sh --built ROOT (--replay ID | --landing) [options]
#        scripts/check-site.sh --engine-data DIR (--engine-replay ID | --skirmish Q | --landing) [options]
#        scripts/check-site.sh --hosted URL (--landing | --replay ID | --engine-replay ID | --skirmish Q) [options]
#   One mode, and only the options it takes (MODE_OPTIONS below; --out and --host go with any).
#   --site DIR       a site made by scripts/export-watch-site.sh
#   --page PATH      the page and query from the site's root (default: the export's recording, measure=1)
#   --published ROOT a `replay publish` out root, served with the repository's page code linked beside it
#   --built ROOT     a `replay publish` out root as data host, with the site built for it (build-site.sh)
#                    on another origin; also checks encodings and usage statistics (usage-events.jsonl)
#   --engine-data DIR  a folder in the data bucket's layout as data host, with the site built with
#                    its engine (the one package under DIR/engine/ unless --engine-id names one)
#   --upstream URL   with --engine-data: files not in DIR are fetched from URL and cached
#   --upstream-cache DIR  where --upstream keeps its files (default <out>/upstream)
#   --site-build DIR with --engine-data: the site's build, made there when missing; pages checked one
#                    after another on the same sources and engine share it
#   --landing        the landing page, scrolled to its end and re-ordered; with --hosted, --built or --engine-data
#   --hosted URL     a hosted site: its files and cache headers, then the page the other options name.
#                    CHECK_SITE_HEADERS (JSON object, environment) is sent to the site's origin only
#   --engine-replay ID  the engine page on that replay: isolated, plays --frames with matching
#                    checksums, starts lazily within --max-download and --max-requests
#   --skirmish Q     the skirmish page with address parameters Q (default none): must start and play --frames
#   --frames N       frames the engine plays (default 3000)
#   --max-download MB  the most the engine page may download (default 300)
#   --max-requests N   the most files the engine page may fetch (default 9000)
#   --speed N        the engine page's playback speed (default 0: the game's own)
#   --engine-id ID   with --engine-data: the package under DIR/engine/ to build the site with
#   --engine-barb-id ID  with --engine-id: the package with BARb linked (build-site.sh --engine-barb)
#   --engine-only default|barb  with --engine-barb-id: the page may request only that engine's package
#   --profile DIR    not with --hosted: the browser profile (engine page default: <out>/profile)
#   --timeout S      seconds the page may take (default 180; 1800 for the engine page)
#   --replay ID      the replay of a published folder, from its replays/index.json
#   --tier NAME      full (default) or thin (with --published)
#   --param K=V      a page parameter (repeatable; default play=3)
#   --storage        serve as a storage would (compressed text, cache headers)
#   --renderer R     with --hosted: webgpu or webgl2 (default: the page's choice); not for the landing page
#   --layout phone   with --engine-data or --hosted and --skirmish: an emulated phone (844x390, touch)
#   --listen S       open the page as a visitor, tap once, fail unless a sound starts within S seconds
#   --selection CASES  with --site, --engine-data, or --hosted with --engine-replay: fail if selecting
#                    units lowers the simulation's frame rate (SIZE, SIZE:RANK or box, e.g. 200,50:3,box)
#   --selection-from F  with --selection: first seek to simulation frame F (default 0: none)
#   --host           use Chrome on the host (under the host-browser lock) instead of headless Chromium
#                    (--engine-data also logs every data request with its time: <out>/data-requests.jsonl)
#   --cpu-profile    V8 CPU profiles of the page and its workers into <out>/cpu, their functions by
#                    self time in report.json's "cpu" (not with --listen or --selection)
#   --out DIR        report and screenshot (default: a dated dir under runs/)

set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
source "$(dirname "${BASH_SOURCE[0]}")/page-site.sh"
source "$(dirname "${BASH_SOURCE[0]}")/processes.sh"
[[ ${BASH_SOURCE[0]} != "$0" ]] || enter_own_session "$@"

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE=
PAGE=
PUBLISHED=
BUILT=
ID=
TIER=full
PARAMS=()
SERVE_ARGS=()
LISTEN=
RENDERER=
SELECTION=
SELECTION_FROM=0
HOST=()
OUT=
SITE_PORT=
SERVED=
ORIGINS=()
ENCODED=
EVENTS=
ENGINE_DATA=
DATA=
ENGINE_ID=
ENGINE_BARB_ID=
ENGINE_ONLY=
ENGINE_REPLAY=
SKIRMISH=
UPSTREAM=
UPSTREAM_CACHE=
SITE_BUILD=
HOSTED=
LANDING=
FRAMES=3000
SPEED=0
MAX_DOWNLOAD_MB=300
MAX_REQUESTS=9000
PROFILE=
TIMEOUT=
LAYOUT=
CHECK_ARGS=()
# The built site is served behind a login stand-in (login-stand-in.ts) with this cookie.
LOGIN_COOKIE="session=check-site-login"
LOGIN_ARGS=()
WITHOUT_LOGIN=

usage() {
  die "usage: $0 (--site DIR [--page PATH] | --published ROOT --replay ID [--tier NAME]" \
    "| --built ROOT (--replay ID | --landing) | --engine-data DIR (--engine-replay ID | --skirmish Q | --landing) [--upstream URL]" \
    "| --hosted URL (--landing | --replay ID | --engine-replay ID | --skirmish Q) [--renderer R])" \
    "[--param K=V]... [--storage] [--listen S] [--host] [--cpu-profile] [--frames N] [--profile DIR] [--timeout S] [--out DIR]"
}

# The options each mode takes besides its own, --out and --host.
declare -A MODE_OPTIONS=(
  [--site]="--page --param --storage --listen --selection --selection-from --profile"
  [--published]="--replay --tier --param --storage --listen"
  [--built]="--replay --landing --param --storage --listen"
  [--engine-data]="--engine-replay --skirmish --landing --upstream --upstream-cache --site-build --engine-id --engine-barb-id --engine-only --frames --speed --max-download --max-requests --profile --timeout --selection --selection-from --layout --cpu-profile"
  [--hosted]="--replay --landing --engine-replay --skirmish --frames --speed --max-download --max-requests --listen --timeout --selection --selection-from --renderer --layout --cpu-profile"
)
GIVEN=() # the options given, in order

# Dies unless exactly one mode is given and every option goes with it.
check_mode() {
  local option mode=
  for option in "${GIVEN[@]}"; do
    [[ -v "MODE_OPTIONS[$option]" ]] || continue
    [[ -z $mode ]] || die "$mode and $option are two modes: give one"
    mode=$option
  done
  [[ -n $mode ]] || usage
  for option in "${GIVEN[@]}"; do
    [[ $option == "$mode" || $option == --out || $option == --host ]] && continue
    [[ " ${MODE_OPTIONS[$mode]} " == *" $option "* ]] || die "$option does not go with $mode"
  done
}

parse_args() {
  while (($# > 0)); do
    GIVEN+=("$1")
    case $1 in
      --landing) LANDING=1; shift; continue ;;
      --storage) SERVE_ARGS+=(--storage); shift; continue ;;
      --host) HOST=(--host); shift; continue ;;
      --cpu-profile) CHECK_ARGS+=(--cpu-profile); shift; continue ;;
      --site) SITE=$(option_value "$@") ;;
      --page) PAGE=$(option_value "$@") ;;
      --published) PUBLISHED=$(option_value "$@") ;;
      --built) BUILT=$(option_value "$@") ;;
      --replay) ID=$(option_value "$@") ;;
      --engine-data) ENGINE_DATA=$(option_value "$@") ;;
      --engine-id) ENGINE_ID=$(option_value "$@") ;;
      --engine-barb-id) ENGINE_BARB_ID=$(option_value "$@") ;;
      --engine-only) ENGINE_ONLY=$(option_value "$@") ;;
      --engine-replay) ENGINE_REPLAY=$(option_value "$@") ;;
      --skirmish) SKIRMISH=$(option_value "$@") ;;
      --upstream) UPSTREAM=$(option_value "$@") ;;
      --upstream-cache) UPSTREAM_CACHE=$(option_value "$@") ;;
      --site-build) SITE_BUILD=$(option_value "$@") ;;
      --hosted) HOSTED=$(option_value "$@") ;;
      --frames) FRAMES=$(option_value "$@") ;;
      --max-download) MAX_DOWNLOAD_MB=$(option_value "$@") ;;
      --max-requests) MAX_REQUESTS=$(option_value "$@") ;;
      --speed) SPEED=$(option_value "$@") ;;
      --profile) PROFILE=$(option_value "$@") ;;
      --timeout) TIMEOUT=$(option_value "$@") ;;
      --tier) TIER=$(option_value "$@") ;;
      --param) PARAMS+=("$(option_value "$@")") ;;
      --listen) LISTEN=$(option_value "$@") ;;
      --renderer) RENDERER=$(option_value "$@") ;;
      --layout) LAYOUT=$(option_value "$@") ;;
      --selection) SELECTION=$(option_value "$@") ;;
      --selection-from) SELECTION_FROM=$(option_value "$@") ;;
      --out) OUT=$(option_value "$@") ;;
      *) usage ;;
    esac
    shift 2
  done
  check_mode
  [[ -n $SITE || (-n $PUBLISHED && -n $ID) || (-n $BUILT && (-n $ID || -n $LANDING)) ||
    (-n $ENGINE_DATA && (-n $ENGINE_REPLAY || -n $SKIRMISH || -n $LANDING)) ||
    (-n $HOSTED && (-n $ID || -n $ENGINE_REPLAY || -n $LANDING || -n $SKIRMISH)) ]] || usage
  [[ -z $ENGINE_DATA || -d $ENGINE_DATA ]] || die "no such folder: $ENGINE_DATA"
  [[ -z $ENGINE_BARB_ID || -n $ENGINE_ID ]] || die "--engine-barb-id goes with --engine-id"
  [[ -z $ENGINE_ONLY || ($ENGINE_ONLY =~ ^(default|barb)$ && -n $ENGINE_BARB_ID) ]] ||
    die "--engine-only is default or barb, and goes with --engine-barb-id"
  [[ -z $UPSTREAM || $UPSTREAM =~ ^https?://[^/]+/(.*/)?$ ]] || die "--upstream takes an address ending in /"
  [[ $FRAMES =~ ^[1-9][0-9]*$ && $SPEED =~ ^[0-9]+$ && $MAX_DOWNLOAD_MB =~ ^[1-9][0-9]*$ &&
    $MAX_REQUESTS =~ ^[1-9][0-9]*$ ]] ||
    die "--frames, --speed, --max-download and --max-requests take whole numbers"
  [[ -z $TIMEOUT || $TIMEOUT =~ ^[0-9]+$ ]] || die "--timeout takes whole seconds"
  [[ -z $SITE || -d $SITE ]] || die "no such site: $SITE"
  [[ -z $LISTEN || $LISTEN =~ ^[0-9]+$ ]] || die "--listen needs whole seconds"
  [[ -z $RENDERER || $RENDERER =~ ^(webgpu|webgl2)$ ]] || die "--renderer is webgpu or webgl2"
  [[ -z $LAYOUT || $LAYOUT == phone ]] || die "--layout is phone"
  [[ $SELECTION_FROM =~ ^[0-9]+$ ]] || die "--selection-from takes a frame number"
  [[ -z $SELECTION || $SELECTION =~ ^(box|[0-9]+(:[0-9]+)?)(,(box|[0-9]+(:[0-9]+)?))*$ ]] || die "--selection needs sizes such as 1,50,200:3,box"
  [[ ${#PARAMS[@]} -gt 0 || -n $LISTEN || -n $SELECTION ]] || PARAMS=(play=3)
  [[ -n $OUT ]] || OUT="$(bar_web_root)/runs/$(date +%F)-check-site-$(date +%H%M%S)"
  mkdir -p "$OUT"
}

site_for_published() {
  local root site sub
  root=$(realpath "$PUBLISHED")
  site="$OUT/site"
  rm -rf "$site" # a link made into an old site would follow its links into the published folder
  build_page_packages
  link_renderer "$site" scene webgpu assets stream webgl2
  ln -s "$REPO/pages" "$site/pages"
  for sub in content recordings replays; do ln -s "$root/$sub" "$site/$sub"; done
  SITE=$site
  jq -e --arg id "$ID" '.replays[] | select(.id == $id)' "$root/replays/index.json" >/dev/null ||
    die "replays/index.json has no replay $ID"
  [[ $TIER == full ]] || thin_details "$root" "$site"
  PAGE="pages/player/watch/index.html?replay=$ID$(measure_param)"
}

# The replay's details rewritten to name its thin tier.
thin_details() {
  local root=$1 site=$2 file
  rm "$site/replays"
  mkdir "$site/replays"
  for file in "$root"/replays/*; do ln -s "$file" "$site/replays/$(basename "$file")"; done
  rm "$site/replays/$ID.json"
  jq --arg tier "$TIER" '.ahead |= map(if .kind == "recording" then .url |= sub("/manifest.json$"; "/\($tier)/manifest.json") else . end)' \
    "$root/replays/$ID.json" >"$site/replays/$ID.json"
}

page_of_export() {
  local start
  start=$(jq -r '.start_url' "$SITE/pages/player/watch/manifest.webmanifest")
  PAGE="pages/player/watch/${start#./}$(measure_param)"
}

# measure=1 makes the page report when done; a visitor's page has none.
measure_param() {
  [[ -n $LISTEN || -n $SELECTION ]] || echo "&measure=1"
}

measure_query() {
  [[ -n $LISTEN || -n $SELECTION ]] || echo "?measure=1"
}

SERVER_PIDS=()

stop_servers() {
  local pid
  for pid in "${SERVER_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
}

# serve DIR LOG PORT [ARGS...]: starts a dev server; sets SERVED to its address once it listens.
serve() {
  local dir=$1 log=$2 port=$3 pid
  shift 3
  "$REPO/scripts/serve-site.sh" "$dir" --port "$port" "$@" >"$log" 2>&1 &
  pid=$!
  SERVER_PIDS+=("$pid")
  for _ in $(seq 1 100); do
    SERVED=$(grep -oE 'http://127\.0\.0\.1:[0-9]+' "$log" | head -n 1 || true)
    [[ -z $SERVED ]] || return 0
    kill -0 "$pid" 2>/dev/null || die "the server stopped: $log"
    sleep 0.2
  done
  die "the server did not start: $log"
}

start_server() {
  serve "$SITE" "$OUT/server.log" "${SITE_PORT:-0}" "${SERVE_ARGS[@]}"
  URL=$SERVED
}

free_port() {
  node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })'
}

# Serves the published folder as data host and builds the site for it; sets DATA.
built_site() {
  SITE_PORT=$(free_port)
  EVENTS="$OUT/usage-events.jsonl"
  rm -f "$EVENTS"
  serve "$(realpath "$BUILT")" "$OUT/data-server.log" 0 --no-isolation --no-feedback --storage \
    --cors "http://127.0.0.1:$SITE_PORT" --events "$EVENTS"
  DATA=$SERVED
  SITE="$OUT/site"
  rm -rf "$SITE"
  rm -rf "$SITE.maps"
  "$REPO/scripts/build-site.sh" --data "$DATA/" --events "$DATA/events" --online --out "$SITE" >"$OUT/build.log"
  check_references "$SITE"
  SERVE_ARGS+=(--headers --no-feedback --storage)
  serve_behind_login
}

# As the hosted site: a request without the cookie (a fetch without credentials) is noted
# in WITHOUT_LOGIN.
serve_behind_login() {
  WITHOUT_LOGIN="$OUT/without-login.txt"
  : >"$WITHOUT_LOGIN"
  SERVE_ARGS+=(--login "$LOGIN_COOKIE" --login-refused "$WITHOUT_LOGIN")
  LOGIN_ARGS=(--cookie "$LOGIN_COOKIE")
}

check_login() {
  [[ -n $WITHOUT_LOGIN && -s $WITHOUT_LOGIN ]] || return 0
  die "requests to the site without its login (asked without credentials): $(paste -sd ' ' "$WITHOUT_LOGIN")"
}

site_links() {
  if [[ -n $WITHOUT_LOGIN ]]; then
    CHECK_SITE_HEADERS="{\"cookie\": \"$LOGIN_COOKIE\"}" node "$REPO/tests/browser/src/site-links.ts" "$@"
  else
    node "$REPO/tests/browser/src/site-links.ts" "$@"
  fi
}

site_for_built() {
  local root data entry folder
  root=$(realpath "$BUILT")
  built_site
  data=$DATA
  entry=$(jq -c --arg id "$ID" '.replays[] | select(.id == $id)' "$root/replays/index.json")
  [[ -n $entry ]] || die "replays/index.json has no replay $ID"
  PAGE="replays/watch/$ID$(measure_query)"
  ORIGINS=(--origins "http://127.0.0.1:$SITE_PORT,$data")
  folder=$(jq -r '.rec | sub("^\\.\\./"; "")' <<<"$entry")
  ENCODED="$data/$folder$(jq -r '(.header // .start).file' "$root/${folder}manifest.json")"
}

# Every reference resolves and cache headers are right (tests/browser/src/site-references.ts).
check_references() {
  ensure_npm_packages "$REPO/pages"
  node "$REPO/tests/browser/src/site-references.ts" "$@" || die "the site's files or cache headers are wrong: $1"
}

check_events() {
  [[ -s $EVENTS ]] || die "the page sent no usage statistics ($EVENTS is empty)"
  local names
  names=$(jq -r --arg id "$ID" 'select(.context.replay == $id) | .events[].name' "$EVENTS" | sort -u)
  grep -qx open <<<"$names" || die "no 'open' event for $ID in $EVENTS"
  grep -qx first_picture <<<"$names" || die "no 'first_picture' event for $ID in $EVENTS"
  log "usage statistics: $(wc -l <"$EVENTS") batches; events: $(tr '\n' ' ' <<<"$names")"
}

# A site that was not exported has no debug configuration, which the pages ask for.
add_debug_config() {
  [[ -e $SITE/debug/config.json ]] && return 0
  mkdir -p "$SITE/debug"
  echo '{"enabled":false}' >"$SITE/debug/config.json"
}

serve_debug_if_on() {
  [[ $(jq -r '.enabled // false' "$SITE/debug/config.json" 2>/dev/null) == true ]] || return 0
  SERVE_ARGS+=(--debug)
}

engine_package() {
  local packages
  [[ -z $ENGINE_ID ]] || { echo "$ENGINE_ID"; return; }
  mapfile -t packages < <(find -L "$ENGINE_DATA/engine" -mindepth 2 -maxdepth 2 -name manifest.json -printf '%h\n' | xargs -rn1 basename)
  ((${#packages[@]} == 1)) || die "$ENGINE_DATA/engine/ holds ${#packages[@]} packages; name one with --engine-id"
  echo "${packages[0]}"
}

# The host's Chrome keeps its cache and OPFS per origin, so runs there reuse the same ports.
host_ports_dir() {
  echo "$(bar_web_root)/cache/host-chrome"
}

ports_dir() {
  if ((${#HOST[@]} > 0)); then host_ports_dir; else echo "${PROFILE:-$OUT/profile}"; fi
}

# The same port each time for a profile (role: site or data): OPFS is kept per origin.
profile_port() {
  local profile=$1 role=$2
  mkdir -p "$profile"
  [[ -f $profile/$role-port ]] || free_port >"$profile/$role-port"
  cat "$profile/$role-port"
}

# $1 is the default engine's package.
forbid_other_engine() {
  case $ENGINE_ONLY in
    default) CHECK_ARGS+=(--forbid "/engine/$ENGINE_BARB_ID") ;;
    barb) CHECK_ARGS+=(--forbid "/engine/$1") ;;
  esac
}

# The site at $SITE for data host $1 and the engine options after it, from --site-build's build if given.
build_engine_site() {
  local data=$1 build=("${@:2}")
  if [[ -n $SITE_BUILD ]]; then
    [[ -e $SITE_BUILD ]] || "$REPO/scripts/build-site.sh" --build-only "${build[@]}" --out "$SITE_BUILD"
    build=(--from-build "$SITE_BUILD")
  fi
  "$REPO/scripts/build-site.sh" "${build[@]}" --data "$data/" --online --out "$SITE"
}

site_for_engine_data() {
  local root data package
  root=$(realpath "$ENGINE_DATA")
  package=$(engine_package)
  local upstream=()
  [[ -z $UPSTREAM ]] || upstream=(--upstream "$UPSTREAM" --upstream-cache "${UPSTREAM_CACHE:-$OUT/upstream}")
  SITE_PORT=$(profile_port "$(ports_dir)" site)
  serve "$root" "$OUT/data-server.log" "$(profile_port "$(ports_dir)" data)" \
    --no-isolation --no-feedback --storage \
    --cors "http://127.0.0.1:$SITE_PORT" "${upstream[@]}" --request-log "$OUT/data-requests.jsonl"
  data=$SERVED
  SITE="$OUT/site"
  rm -rf "$SITE"
  local engine=(--engine "$data/engine/$package/")
  [[ -z $ENGINE_BARB_ID ]] || engine+=(--engine-barb "$data/engine/$ENGINE_BARB_ID/")
  forbid_other_engine "$package"
  build_engine_site "$data" "${engine[@]}" >"$OUT/build.log"
  SERVE_ARGS+=(--headers --no-feedback)
  serve_behind_login
}

with_param() {
  local url=$1 param=$2
  if [[ $url == *\?* ]]; then echo "$url&$param"; else echo "$url?$param"; fi
}

# Sets PAGE_URL, ORIGINS and CHECK_ARGS for a served or hosted site.
page_on_site() {
  local site=$1 links
  if [[ -n $ENGINE_REPLAY ]]; then
    local visitor=()
    [[ -z $SELECTION ]] || visitor=(--visitor)
    links=$(site_links "$site" --engine "$ENGINE_REPLAY" \
      --frames "$FRAMES" --speed "$SPEED" "${visitor[@]}")
    CHECK_ARGS+=(--isolated --timeout "${TIMEOUT:-1800}")
    if [[ -n $SELECTION ]]; then
      CHECK_ARGS+=(--selection "$SELECTION" --selection-from "$SELECTION_FROM")
    else
      CHECK_ARGS+=(--memory)
    fi
    [[ -n $HOSTED ]] || CHECK_ARGS+=(--profile "${PROFILE:-$OUT/profile}")
    # Chrome on the host keeps its profile: a hosted check there is a first visit too
    [[ -z $HOSTED || ${#HOST[@]} -eq 0 ]] || CHECK_ARGS+=(--cold)
  elif [[ -n $SKIRMISH ]]; then
    links=$(site_links "$site" --skirmish "$SKIRMISH" --frames "$FRAMES")
    CHECK_ARGS+=(--isolated --timeout "${TIMEOUT:-900}")
    [[ -z $LAYOUT ]] || CHECK_ARGS+=(--phone)
    [[ -n $HOSTED ]] || CHECK_ARGS+=(--profile "${PROFILE:-$OUT/profile}")
  elif [[ -n $LANDING ]]; then
    links=$(site_links "$site" --landing)
    CHECK_ARGS+=(--scroll)
  else
    local visitor=()
    [[ -z $LISTEN ]] || visitor=(--visitor)
    links=$(site_links "$site" --watch "$ID" "${visitor[@]}")
    [[ -z $LISTEN ]] || CHECK_ARGS+=(--listen "$LISTEN")
    [[ -z $TIMEOUT ]] || CHECK_ARGS+=(--timeout "$TIMEOUT")
    [[ -z $PROFILE ]] || CHECK_ARGS+=(--profile "$PROFILE")
  fi
  PAGE_URL=$(jq -r .page <<<"$links")
  [[ -z $RENDERER || -n $LANDING ]] || PAGE_URL=$(with_param "$PAGE_URL" "renderer=$RENDERER")
  [[ $(jq -r .beacon <<<"$links") != true ]] || CHECK_ARGS+=(--beacon)
  ORIGINS=(--origins "$(jq -r '.origins | join(",")' <<<"$links")")
  # a 404 of one data source for a file a later one answered is the site's fallback, not a problem
  local sources
  sources=$(jq -r '.sources // [] | join(",")' <<<"$links")
  [[ -z $sources ]] || CHECK_ARGS+=(--sources "$sources")
  log "page: $PAGE_URL"
}

engine_summary() {
  jq -r '.report.result as $r | "engine: \($r.sync.framesLogged // 0) frames logged, demo checksums \($r.sync.demo.matched // 0) of \($r.sync.demo.total // 0); downloaded \(($r.files.download.downloadedBytes // 0) + ($r.files.content.downloadedBytes // 0)) bytes; first picture at \([$r.phases[]? | select(.phase == "first-picture") | .atMs][0] // "none") ms; linear memory \($r.linearMemoryBytes // 0) bytes; peak measured memory \(.report.memory.peakBytes // .report.memory.unavailable // "none")"' \
    "$OUT/report.json"
}

# The page's placecheck, barbcheck, datacheck and chatcheck results, where it ran them.
skirmish_verdict() {
  local played data chat place barb
  place=$(jq -c '.report.result.place // null' "$OUT/report.json")
  [[ $place == null || $(jq -r '.ok' <<<"$place") == true ]] ||
    die "skirmish ($SKIRMISH): the place check failed: $(jq -c '.problems' <<<"$place")"
  barb=$(jq -c '.report.result.barb // null' "$OUT/report.json")
  [[ $barb == null || $(jq -r '.ok' <<<"$barb") == true ]] ||
    die "skirmish ($SKIRMISH): the BARb check failed: $(jq -c '.problems' <<<"$barb")"
  played=$(jq -r '.report.result.played // 0' "$OUT/report.json")
  ((played >= FRAMES)) || die "skirmish ($SKIRMISH): the game did not play $FRAMES frames"
  data=$(jq -c '.report.result.data // null' "$OUT/report.json")
  [[ $data == null || $(jq -r '.ok' <<<"$data") == true ]] ||
    die "skirmish ($SKIRMISH): the data check failed: $(jq -c '{rings, metal}' <<<"$data")"
  chat=$(jq -c '.report.result.chat // null' "$OUT/report.json")
  [[ $chat == null || $(jq -r '.ok' <<<"$chat") == true ]] ||
    die "skirmish ($SKIRMISH): the chat check failed: $(jq -c '.problems' <<<"$chat")"
  local checked=""
  [[ $data == null ]] || checked=", its data check passed (range rings, metal spots)"
  [[ $chat == null ]] || checked+=", its chat check passed (said, logged and shown)"
  [[ $barb == null ]] || checked+=", its BARb check passed (every opponent BARb, and building)"
  [[ $place == null ]] || checked+=", its place check passed (placed by a click, Ready, commander alive)"
  log "skirmish ($SKIRMISH): started, $played frames played$checked"
}

check_site_page() {
  local site=$1 code=0
  page_on_site "$site"
  # Other checks clean /tmp, so the browser's temporary profile lives here.
  mkdir -p "$OUT/tmp"
  TMPDIR="$OUT/tmp" "$REPO/scripts/browser-test.sh" --site-check "$PAGE_URL" "${ORIGINS[@]}" \
    "${CHECK_ARGS[@]}" "${LOGIN_ARGS[@]}" "${HOST[@]}" --out "$OUT" || code=$?
  rm -rf "$OUT/tmp"
  check_login
  [[ -z $ENGINE_REPLAY || -n $SELECTION || ! -f $OUT/report.json ]] || log "$(engine_summary)"
  ((code == 0)) || return "$code"
  [[ -z $SKIRMISH ]] || skirmish_verdict
  [[ -n $ENGINE_REPLAY && -z $SELECTION ]] || return 0
  local verdict
  verdict=$(node "$REPO/tests/browser/src/engine-download.ts" "$OUT/report.json" "$MAX_DOWNLOAD_MB" "$MAX_REQUESTS") ||
    die "engine page: $verdict"
  log "engine page: $verdict"
}

# Held from before the servers start (fixed ports) to the end; child runs see HOST_LOCK_HELD.
hold_host_lock() {
  ((${#HOST[@]} > 0)) || return 0
  mkdir -p "$(bar_web_root)/locks"
  exec 8>>"$(bar_web_root)/locks/host-browser"
  flock --nonblock 8 || { log "waiting for the host-browser lock"; flock 8; }
  export BAR_WEB_HOST_LOCK_HELD=1
}

main() {
  parse_args "$@"
  hold_host_lock
  trap stop_servers EXIT
  if [[ -n $HOSTED ]]; then
    check_references "$HOSTED" --encodings
    check_site_page "$HOSTED"
    return
  fi
  if [[ -n $ENGINE_DATA ]]; then
    site_for_engine_data
    start_server
    check_site_page "$URL/"
    return
  fi
  if [[ -n $BUILT && -n $LANDING ]]; then
    built_site
    start_server
    check_site_page "$URL/"
    return
  fi
  if [[ -n $PUBLISHED ]]; then site_for_published; fi
  if [[ -n $BUILT ]]; then site_for_built; fi
  add_debug_config
  serve_debug_if_on
  if [[ -z $PAGE ]]; then page_of_export; fi
  local param query='' listen=() selection=()
  for param in "${PARAMS[@]}"; do query+="&$param"; done
  [[ -z $LISTEN ]] || listen=(--listen "$LISTEN")
  [[ -z $SELECTION ]] || selection=(--selection "$SELECTION" --selection-from "$SELECTION_FROM")
  # OPFS is kept per origin, so a kept profile needs the same port.
  local profile=()
  if [[ -n $PROFILE ]]; then
    SITE_PORT=$(profile_port "$PROFILE" site)
    profile=(--profile "$PROFILE")
  fi
  start_server
  local code=0
  "$REPO/scripts/browser-test.sh" --site-check "$URL/$PAGE$query" "${listen[@]}" "${selection[@]}" "${ORIGINS[@]}" \
    "${profile[@]}" "${LOGIN_ARGS[@]}" "${HOST[@]}" --out "$OUT" || code=$?
  check_login
  ((code == 0)) || return "$code"
  [[ -z $ENCODED ]] || "$REPO/scripts/check-encoding.sh" "$ENCODED"
  [[ -z $EVENTS ]] || check_events
}

# Sourced by the tests.
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main "$@"
fi
