#!/usr/bin/env bash
# Write a self-contained copy of the watch page with one recording and the game and map files
# it lists, for any static server (docs/pipeline.md, "A site to try on a phone").
#
# Usage: scripts/export-watch-site.sh --recording DIR --store DIR --out DIR [--ground] [--debug] [--feedback-url URL]
#   --recording DIR   a recording's directory with its assets.json (asset-set.ts)
#   --store DIR       the map's files by hash (asset-set.ts --store)
#   --ground          also the map's ground textures (tens of MB)
#   --debug           the pages send their errors and state to /debug/log (serve-site.sh --debug)
#   --feedback-url URL  where the pages post feedback: a path (default /feedback) or an https address
#   --out DIR         the site (must not exist); open pages/watch/index.html?replay=ID
#
# Game files come from $BAR_WEB_ROOT/data/content. A phone texture set and sounds are copied too,
# and the large unit textures' previews are made.

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
RECORDING=
STORE=
OUT=
DEBUG=0
FEEDBACK_URL=/feedback
SITE_JSON=
WANTED='["models","interface","map"]'

usage() {
  die "usage: $0 --recording DIR --store DIR --out DIR [--ground] [--debug] [--feedback-url URL]"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --recording) RECORDING=${2:-}; shift 2 ;;
      --store) STORE=${2:-}; shift 2 ;;
      --out) OUT=${2:-}; shift 2 ;;
      --debug) DEBUG=1; shift ;;
      --feedback-url) FEEDBACK_URL=${2:-}; shift 2 ;;
      --ground) WANTED='["models","interface","map","ground"]'; shift ;;
      *) usage ;;
    esac
  done
  [[ -f $RECORDING/assets.json ]] || die "--recording must hold assets.json (asset-set.ts)"
  [[ -d $STORE ]] || die "no such store: $STORE"
  [[ -n $OUT && ! -e $OUT ]] || die "--out must be a new directory"
  SITE_JSON=$(node "$REPO/pages/site/site-config.ts" --feedback "$FEEDBACK_URL") ||
    die "--feedback-url must be a path or an https address"
}

copy_code() {
  local package
  for package in scene webgpu assets stream webgl2; do
    ensure_npm_packages "$REPO/renderer/ts/$package"
    npm --prefix "$REPO/renderer/ts/$package" run --silent build
    mkdir -p "$OUT/renderer/ts/$package"
    cp -r "$REPO/renderer/ts/$package/dist" "$OUT/renderer/ts/$package/dist"
  done
  copy_pages
}

# The page folders the watch page reaches (pages/site/page-imports.ts), without their tests.
copy_pages() {
  local pages="$REPO/pages" folder
  mkdir -p "$OUT/pages"
  ensure_npm_packages "$REPO/pages"
  node "$REPO/pages/site/page-imports.ts" "$pages" "$pages/watch/index.html" |
    while read -r folder; do
      mkdir -p "$OUT/pages/$folder"
      find "$pages/$folder" -maxdepth 1 -type f ! -name '*.test.mjs' -exec cp -t "$OUT/pages/$folder" {} +
    done
}

replay_id() {
  jq -r '.replay.id' "$RECORDING/manifest.json"
}

page_path() {
  echo "pages/watch/index.html?replay=$(replay_id)"
}

# (pages/debug/session.mjs)
mark_debug() {
  mkdir -p "$OUT/debug"
  if [[ $DEBUG == 1 ]]; then
    echo '{"enabled":true,"endpoint":"/debug/log"}' >"$OUT/debug/config.json"
  else
    echo '{"enabled":false}' >"$OUT/debug/config.json" # the page asks on every load: say no, not a 404
  fi
}

# (pages/shared/site-config.mjs)
mark_feedback() {
  echo "$SITE_JSON" >"$OUT/site.json"
}

write_details() {
  write_local_details "$OUT" "$(replay_id)" "recording/$(replay_id)"
}

point_app_at_recording() {
  local manifest="$OUT/pages/watch/manifest.webmanifest" start
  start="./index.html?replay=$(replay_id)"
  jq --arg start "$start" '.start_url = $start' "$manifest" >"$manifest.new"
  mv "$manifest.new" "$manifest"
}

copied_groups() {
  jq -c '. + ["sounds"]' <<<"$WANTED"
}

copy_assets() {
  local url
  mkdir -p "$OUT/recording"
  cp -r "$RECORDING" "$OUT/recording/$(replay_id)"
  jq -r --argjson groups "$(copied_groups)" '.files[] | select(.group as $g | $groups | index($g)) | .url' \
    "$RECORDING/assets.json" |
    while read -r url; do
      mkdir -p "$OUT/content/$(dirname "$url")"
      if [[ $url == pool/* ]]; then
        cp "$(bar_web_root)/data/content/$url" "$OUT/content/$url"
      else
        cp "$STORE/$url" "$OUT/content/$url"
      fi
    done
}

# The previews of the copied textures (docs/pipeline.md, "Texture previews"), made from them.
make_previews() {
  replay_tool add-previews --root "$OUT" "recording/$(replay_id)" >/dev/null
}

# A published recording names the map's height files in the shared content folder: copy them
# into the exported recording and name them there.
copy_height_files() {
  local dir manifest file
  dir="$OUT/recording/$(replay_id)"
  manifest="$dir/manifest.json"
  jq -r '.heights // {} | .[] | .file' "$manifest" |
    while read -r file; do
      [[ $file == */* ]] && cp "$RECORDING/$file" "$dir/$(basename "$file")"
    done
  jq 'if .heights then .heights[].file |= (split("/") | last) else . end' "$manifest" >"$manifest.new"
  mv "$manifest.new" "$manifest"
}

copy_phone_textures() {
  local phone="$RECORDING/phone-textures.json" url
  if [[ ! -f $phone ]]; then
    # The page asks for the manifest on every load: say there is no set, not a 404.
    echo '{"format":"bar-phone-textures","version":1,"encoders":{},"textures":{}}' >"$OUT/recording/$(replay_id)/phone-textures.json"
    return 0
  fi
  jq -r --argjson groups "$WANTED" --slurpfile set "$phone" '
      [.files[] | select(.group as $g | $groups | index($g)) | .url | split("/") | last | rtrimstr(".gz")] as $wanted
      | $set[0].textures | to_entries[] | select(.key as $k | $wanted | index($k)) | .value.variants[].url' \
    "$RECORDING/assets.json" |
    while read -r url; do
      mkdir -p "$OUT/content/$(dirname "$url")"
      cp "$STORE/$url" "$OUT/content/$url"
    done
}

# Bytes a first visit downloads with textures of family $1 (bc: the originals) at size $2.
first_visit_bytes() {
  local set='{"textures":{}}'
  [[ ! -f $RECORDING/phone-textures.json ]] || set=$(cat "$RECORDING/phone-textures.json")
  jq -r --argjson groups "$WANTED" --argjson set "$set" --arg family "$1" --arg size "$2" '
      def variant($f): ($set.textures[$f.url | split("/") | last | rtrimstr(".gz")] // null) as $t
        | if $t == null or $t.kind == "minimap" then null
          else [$t.variants[] | select((.format | startswith($family)) and .size == $size)] | first end;
      [.files[] | select(.group as $g | $groups | index($g)) | (variant(.) // .) | .bytes] | add' \
    "$RECORDING/assets.json"
}

report_downloads() {
  local first
  first=$(jq '.header.bytes + .chunks[0].bytes' "$RECORDING/manifest.json")
  log "first visit: recording header and first chunk $first bytes; the listed game files (loaded after the first picture; unit pictures only when shown):"
  log "  BC or decoded (no phone set): $(first_visit_bytes bc full) bytes"
  [[ -f $RECORDING/phone-textures.json ]] || return 0
  log "  ASTC: $(first_visit_bytes astc half) bytes at half size, $(first_visit_bytes astc full) at full"
  log "  ETC2: $(first_visit_bytes etc2 half) bytes at half size, $(first_visit_bytes etc2 full) at full"
}

report_sounds() {
  log "sounds (fetched when the sound starts): $(jq -r '[.files[] | select(.group == "sounds") | .bytes] | "\(length) files, \(add // 0) bytes"' "$RECORDING/assets.json")"
}

main() {
  parse_args "$@"
  copy_code
  copy_assets
  make_previews
  copy_height_files
  copy_phone_textures
  report_downloads
  report_sounds
  write_details
  point_app_at_recording
  mark_debug
  mark_feedback
  log "site in $OUT ($(du -sh "$OUT" | cut -f1)); page: $(page_path)"
}

main "$@"
