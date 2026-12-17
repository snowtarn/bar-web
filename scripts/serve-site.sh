#!/usr/bin/env bash
# Serve a directory (e.g. an exported watch site) with the dev server, in the foreground.
#
# Usage: scripts/serve-site.sh DIR [--port N] [--debug] [--storage] [--no-isolation] [--no-feedback] [--cors ORIGIN]... [--upstream URL --upstream-cache DIR]
#   --debug   pages send their errors and state to DIR/debug-logs/ (local and private networks only)
#   --storage serve as a storage or CDN would (compressed text, cache headers)
#   --no-feedback  no feedback endpoint (else POST /feedback writes reports under DIR/feedback/)
#   --cors ORIGIN  serve DIR as a data host for pages on ORIGIN (repeatable)
#   --upstream URL --upstream-cache DIR  files not under DIR are fetched from URL and cached in DIR
#
# Example (the demo, in the background):
#   nohup scripts/serve-site.sh ~/bar-web/demo/watch-8v8 --port 8141 --debug >~/bar-web/demo/watch-8v8-server.log 2>&1 &

set -euo pipefail
source "$(dirname "$0")/lib.sh"

HELPER="$(cd "$(dirname "$0")/../tests/browser" && pwd)"

main() {
  [[ $# -ge 1 && -d $1 ]] || die "usage: $0 DIR [--port N] [--debug] [--storage] [--no-isolation] [--no-feedback] [--cors ORIGIN]... [--upstream URL --upstream-cache DIR]"
  ensure_npm_packages "$HELPER"
  exec node "$HELPER/src/serve.ts" "$@"
}

main "$@"
