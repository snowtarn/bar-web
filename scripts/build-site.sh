#!/usr/bin/env bash
# Build the static site a host serves: pages, hashed bundles, site configuration and
# headers with each page's content security policy (docs/site.md). Two steps that can
# run apart: a build shared by every site (--build-only), then one site's configuration
# (--from-build).
#
# Usage: scripts/build-site.sh --data URL [--data URL...] --out DIR [--maps DIR] [--engine URL... [--engine-barb URL...] [--engine-light URL...] [--engine-recorder URL...]] [--feedback URL] [--conversions PATH] [--replay-events PATH] [--contribute PATH --contribute-upload ORIGIN] [--finer-models URL] [--source URL] [--events URL] [--views URL] [--web-analytics TOKEN] [--indexable ORIGIN] [--online]
#        scripts/build-site.sh --build-only --out DIR [--engine URL... [--engine-barb URL...] [--engine-light URL...] [--engine-recorder URL...]]
#        scripts/build-site.sh --from-build DIR --data URL [--data URL...] --out DIR [the site's options]
#   --build-only           a build only (DIR: build.json, site/, maps/); prints its id
#   --from-build DIR       the site from the build in DIR; no --engine, no --maps
#   --data URL             published data's base address (https, ending in /); repeat for
#                          fallback sources, asked in order
#   --engine URL           a published engine package, once per supported version; enables
#                          engine replays (without it: recorded replays only)
#   --engine-barb URL      the BARb build for an --engine's version, at most one per version
#   --engine-light URL     the light engine for an --engine's version, at most one per version: the
#                          every game but a player's on BAR's lobby runs it
#   --engine-recorder URL  the engine with the recorder for an --engine's version, at most one per
#                          version: what the contribute page runs
#   --out DIR              the site (must not exist)
#   --maps DIR             source maps, never served (must not exist; default DIR.maps)
#   --feedback URL         feedback form endpoint (site path or https); off without it
#   --conversions PATH     where visitors ask for a replay to be converted (site path); off without it
#   --replay-events PATH   where the watch page asks for a replay's events (site path, such as
#                          /api/replays/events); no Events panel without it
#   --contribute PATH      the page where visitors record replays in their browser, and where it asks
#                          for games (site path, such as /api/contribute); no such page without it
#   --contribute-upload ORIGIN  the host that takes its recordings (https, no path)
#   --finer-models URL     the Ultra quality's unit models (https, ending in /); without it the
#                          site's own /finer-models/
#   --source URL           source link in the landing page's foot (https)
#   --events URL           usage statistics endpoint, OTLP/HTTP JSON logs (site path or https)
#   --views URL            replay view counts endpoint (site path); no counts without it
#   --web-analytics TOKEN  Cloudflare Web Analytics site token
#   --indexable ORIGIN     allow search engines: public origin (https, no path); else noindex
#   --online               lobby, rooms and open games on; policies allow relay and loopback

set -euo pipefail
source "$(dirname "$0")/lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
DATA=()
MODE=()
OUT=
MAPS=
ENGINE=()
FEEDBACK=()
CONVERSIONS=()
REPLAY_EVENTS=()
CONTRIBUTE=()
FINER_MODELS=()
SOURCE=()
USAGE=()
INDEXABLE=()
ONLINE=()

usage() {
  die "usage: $0 [--build-only | --from-build DIR] --data URL [--data URL...] --out DIR [--maps DIR] [--engine URL... [--engine-barb URL...] [--engine-light URL...] [--engine-recorder URL...]] [--feedback URL] [--conversions PATH] [--replay-events PATH] [--contribute PATH --contribute-upload ORIGIN] [--finer-models URL] [--source URL] [--events URL] [--views URL] [--web-analytics TOKEN] [--indexable ORIGIN] [--online]"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --data) DATA+=(--data "$(option_value "$@")") ;;
      --from-build) MODE=(--from-build "$(option_value "$@")") ;;
      --build-only)
        MODE=(--build-only)
        shift
        continue
        ;;
      --engine) ENGINE+=(--engine "$(option_value "$@")") ;;
      --engine-barb) ENGINE+=(--engine-barb "$(option_value "$@")") ;;
      --engine-light) ENGINE+=(--engine-light "$(option_value "$@")") ;;
      --engine-recorder) ENGINE+=(--engine-recorder "$(option_value "$@")") ;;
      --feedback) FEEDBACK=(--feedback "$(option_value "$@")") ;;
      --conversions) CONVERSIONS=(--conversions "$(option_value "$@")") ;;
      --replay-events) REPLAY_EVENTS=(--replay-events "$(option_value "$@")") ;;
      --contribute | --contribute-upload) CONTRIBUTE+=("$1" "$(option_value "$@")") ;;
      --finer-models) FINER_MODELS=(--finer-models "$(option_value "$@")") ;;
      --source) SOURCE=(--source "$(option_value "$@")") ;;
      --indexable) INDEXABLE=(--indexable "$(option_value "$@")") ;;
      --online)
        ONLINE=(--online)
        shift
        continue
        ;;
      --out) OUT=$(option_value "$@") ;;
      --maps) MAPS=$(option_value "$@") ;;
      --events | --views | --web-analytics) USAGE+=("$1" "$(option_value "$@")") ;;
      *) usage ;;
    esac
    shift 2
  done
  [[ -n $OUT ]] || usage
  [[ ${MODE[0]:-} == --build-only || ${#DATA[@]} -gt 0 ]] || usage
  [[ ! -e $OUT ]] || die "--out must be a new directory"
  if ((${#MODE[@]} == 0)); then
    MAPS=${MAPS:-$OUT.maps}
    [[ ! -e $MAPS ]] || die "--maps must be a new directory"
  fi
}

run_build() {
  local maps=()
  [[ -z $MAPS ]] || maps=(--maps "$MAPS")
  node "$REPO/pages/site/build-site.ts" "${MODE[@]}" "${DATA[@]}" --out "$OUT" "${maps[@]}" "${ENGINE[@]}" "${FEEDBACK[@]}" "${CONVERSIONS[@]}" "${REPLAY_EVENTS[@]}" "${CONTRIBUTE[@]}" "${FINER_MODELS[@]}" "${SOURCE[@]}" "${USAGE[@]}" "${INDEXABLE[@]}" "${ONLINE[@]}"
}

main() {
  parse_args "$@"
  [[ ${MODE[0]:-} == --from-build ]] || build_page_packages
  ensure_npm_packages "$REPO/pages"
  run_build
  log "$OUT ($(du -sh "$OUT" | cut -f1)) from ${MODE[*]:-a build of this checkout}"
}

main "$@"
