#!/usr/bin/env bash
# Fail when a file system has less free space than required.
#
# Usage: scripts/check-disk.sh [min-free-gb] [path]   (defaults: 10, /)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

free_gb() {
  df --output=avail -BG "$1" | tail -n 1 | tr -dc '0-9'
}

main() {
  local min=${1:-10} path=${2:-/}
  local free
  free=$(free_gb "$path")
  if ((free < min)); then
    die "only ${free} GB free on $path, need at least ${min} GB"
  fi
  echo "${free} GB free on $path (minimum ${min} GB)"
}

main "$@"
