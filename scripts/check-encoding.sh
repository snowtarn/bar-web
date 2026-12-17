#!/usr/bin/env bash
# Check that a data host's cache keeps encodings apart (tests/browser/src/encoding-check.ts).
# Each URL, stored with Content-Encoding br, is asked for with and without Brotli, in both orders.
#
# Usage: scripts/check-encoding.sh [--negotiated] URL...
#   --negotiated        the host compresses the URLs per request: each gets the encoding it named
#   CHECK_SITE_HEADERS  JSON object of headers sent with every request (a login)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

HELPER="$(cd "$(dirname "$0")/../tests/browser" && pwd)"

main() {
  [[ $# -ge 1 ]] || die "usage: $0 [--negotiated] URL..."
  ensure_npm_packages "$HELPER"
  node "$HELPER/src/encoding-check.ts" "$@"
}

main "$@"
