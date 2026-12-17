#!/usr/bin/env bash
# Run on the Mac: append each browser process's memory footprint (top's MEM column) as CSV
# `epoch_seconds,pid,command,mem` to FILE until Ctrl-C (docs/safari.md). macOS bash 3.2 and top only.
#
# Usage: scripts/mac-memory-log.sh FILE [SECONDS]   (default every 5 seconds)

set -euo pipefail

PATTERN='WebKit|Safari|Google Chrome|Chrome Helper'

sample() {
  local now
  now=$(date +%s)
  top -l 1 -o mem -n 60 -stats pid,mem,command |
    awk -v now="$now" -v pattern="$PATTERN" '
      $1 ~ /^[0-9]+$/ {
        pid = $1; mem = $2; $1 = ""; $2 = ""; sub(/^ +/, "")
        if ($0 ~ pattern) printf "%s,%s,%s,%s\n", now, pid, $0, mem
      }'
}

main() {
  local file=${1:-} every=${2:-5}
  [[ -n $file ]] || { echo "usage: $0 FILE [SECONDS]" >&2; exit 2; }
  [[ $(uname) == Darwin ]] || { echo "error: run this on the Mac" >&2; exit 1; }
  [[ -s $file ]] || echo "epoch,pid,command,mem" >"$file"
  echo "logging browser memory to $file every ${every}s; Ctrl-C stops" >&2
  while true; do
    sample >>"$file"
    sleep "$every"
  done
}

main "$@"
