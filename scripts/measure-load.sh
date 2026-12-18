#!/usr/bin/env bash
# Run the same browser-replay.sh command several times and print each run's load phases (ms)
# and the median time to the first picture. Each run gets a fresh port (host Chrome may serve
# a stale script on a reused one).
#
# Usage: scripts/measure-load.sh [--runs N] [--port N] <out-dir> <label> -- <browser-replay.sh arguments>
#   --runs N    number of runs (default 3)
#   --port N    the same port for every run, for return visits (without --cold)
# Each run's output goes to <out-dir>/<label>-<i>/; do not give browser-replay.sh an <out-dir>.
# Example, a skirmish's first visit at 50 Mbit/s:
#   scripts/measure-load.sh --runs 3 ~/bar-web/runs/load cold50 -- --link <id> --viewer \
#     --view skirmish=1 --view measure=0 --view stop=measured --cold --net-mbit 50 --storage

set -euo pipefail
source "$(dirname "$0")/lib.sh"
REPO="$(cd "$(dirname "$0")/.." && pwd)"

PHASES=(load-engine engine-js helper prepared engine engine-first-log engine-archive engine-map engine-game start shown first-picture)

usage() {
  die "usage: $0 [--runs N] [--port N] <out-dir> <label> -- <browser-replay.sh arguments>"
}

phases_of() {
  local result=$1 phase
  for phase in "${PHASES[@]}"; do
    jq -r --arg p "$phase" '.result.phases[]? | select(.phase == $p) | "\($p)=\(.atMs)"' "$result" | head -1
  done
}

median() {
  sort -n | awk '{ v[NR] = $1 } END { print v[int((NR + 1) / 2)] }'
}

one_run() {
  local out=$1 port=$2
  shift 2
  "$REPO/scripts/browser-replay.sh" --port "$port" "$@" "$out" >"$out.log" 2>&1 ||
    die "run $out failed, see $out.log"
  local result
  result=$(find "$out/browser" -name '*.json' | head -1)
  [[ -n $result ]] || die "run $out wrote no result"
  phases_of "$result" | tr '\n' ' '
  echo
}

main() {
  local runs=3 fixed=
  while [[ ${1:-} == --runs || ${1:-} == --port ]]; do
    if [[ $1 == --runs ]]; then runs=${2:-}; else fixed=${2:-}; fi
    shift 2
  done
  if (($# < 4)) || [[ $3 != -- ]]; then usage; fi
  local dir=$1 label=$2 port first
  shift 3
  mkdir -p "$dir"
  port=${fixed:-$((20000 + $(date +%s) % 20000))}
  local firsts=()
  for ((i = 1; i <= runs; i++)); do
    local line
    line=$(one_run "$dir/$label-$i" $((fixed ? port : port + i)) "$@")
    echo "$label $i: $line"
    first=$(grep -o 'first-picture=[0-9]*' <<<"$line" | cut -d= -f2)
    [[ -n $first ]] || die "run $i reached no first picture"
    firsts+=("$first")
  done
  echo "$label median first picture: $(printf '%s\n' "${firsts[@]}" | median) ms"
}

main "$@"
