#!/usr/bin/env bash
# Serve the site built from this checkout with the local engine packages, for a browser on a
# Mac to which the ports are forwarded. A data host with only the packages, standing in for the
# published one, and the built site, as check-site.sh --engine-data. Fixed ports keep the
# browser's cache warm. Prints the skirmish page's address (docs/safari.md).
#
# Usage: scripts/serve-local-site.sh [--port N] [--upstream URL] [--packages DEFAULT BARB]
#   --port N        the site's port (default 8350); the data host is on N+1
#   --upstream URL  the data host the game content comes from (default https://bar-data.snowtarn.dev/)
#   --packages DEFAULT BARB  the two package folders (default: built by scripts/build-local-engine.sh)
#   LOCAL_SITE_DIR  where the site and data are made afresh (default $BAR_WEB_ROOT/runs/local-site)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

PORT=8350
UPSTREAM=https://bar-data.snowtarn.dev/
PACKAGES=()
SERVER_PIDS=()

usage() {
  die "usage: $0 [--port N] [--upstream URL] [--packages DEFAULT BARB]"
}

parse_args() {
  while (($# > 0)); do
    case $1 in
      --port) PORT=${2:-}; shift 2 ;;
      --upstream) UPSTREAM=${2:-}; shift 2 ;;
      --packages) PACKAGES=("${2:-}" "${3:-}"); shift 3 ;;
      *) usage ;;
    esac
  done
  [[ $PORT =~ ^[0-9]+$ && $UPSTREAM == https://*/ ]] || usage
}

packages() {
  if ((${#PACKAGES[@]} == 2)); then
    printf '%s\n' "${PACKAGES[@]}"
  else
    "$SCRIPTS/build-local-engine.sh"
  fi
}

data_folder() {
  local dir=$1 package
  shift
  mkdir -p "$dir/engine"
  for package in "$@"; do
    [[ -f $package/manifest.json ]] || die "$package is not an engine package"
    ln -sfn "$(realpath "$package")" "$dir/engine/$(basename "$package")"
  done
}

stop_servers() {
  local pid
  for pid in "${SERVER_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
}

serve() {
  local dir=$1 port=$2 log=$3
  shift 3
  "$SCRIPTS/serve-site.sh" "$dir" --port "$port" "$@" >"$log" 2>&1 &
  SERVER_PIDS+=("$!")
  for _ in $(seq 1 100); do
    grep -q "http://127.0.0.1:$port" "$log" && return 0
    kill -0 "${SERVER_PIDS[-1]}" 2>/dev/null || die "the server stopped: $log"
    sleep 0.2
  done
  die "the server did not start: $log"
}

main() {
  parse_args "$@"
  local out site_origin data_port engine barb
  out=${LOCAL_SITE_DIR:-$(bar_web_root)/runs/local-site}
  mapfile -t PACKAGES < <(packages)
  ((${#PACKAGES[@]} == 2)) || die "expected two engine packages, got: ${PACKAGES[*]}"
  rm -rf "$out"
  mkdir -p "$out"
  data_folder "$out/data" "${PACKAGES[@]}"
  engine=$(basename "${PACKAGES[0]}")
  barb=$(basename "${PACKAGES[1]}")
  site_origin=http://127.0.0.1:$PORT
  data_port=$((PORT + 1))
  trap stop_servers EXIT
  trap "exit 143" TERM INT
  serve "$out/data" "$data_port" "$out/data-server.log" --no-isolation --no-feedback --storage \
    --cors "$site_origin" --upstream "$UPSTREAM" \
    --upstream-cache "$(bar_web_root)/cache/local-site/upstream"
  local data=http://127.0.0.1:$data_port/
  log "building the site (engine $engine, BARb $barb)"
  "$SCRIPTS/build-site.sh" --data "$data" --engine "${data}engine/$engine/" \
    --engine-barb "${data}engine/$barb/" --online --out "$out/site" >"$out/build.log"
  serve "$out/site" "$PORT" "$out/site-server.log" --headers --no-feedback
  echo "$site_origin/play"
  wait
}

main "$@"
