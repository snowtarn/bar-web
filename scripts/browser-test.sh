#!/usr/bin/env bash
# The only entry point that starts or connects to a browser. Runs test pages in
# Chrome on the host, or with --headless in headless Chromium on this machine.
#
# Usage: scripts/browser-test.sh [options] [test...]   (--help lists the options)
#        scripts/browser-test.sh --selftest   headless Chromium's own tests (WebGPU, canvas)
#        scripts/browser-test.sh --site-check URL [--timeout S] [--listen S] [--host] [--out DIR]
#                                             load a served page; fail on any error (scripts/check-site.sh)
#        scripts/browser-test.sh --host --profile-usage | --profile-clean
#                                             report or clear our site data in the host Chrome; a host
#                                             run clears it above BAR_WEB_PROFILE_LIMIT_GB (default 5)
#        scripts/browser-test.sh --phone [--host] --recording DIR --content DIR --out DIR [--what ...]
#                                             the watch page's phone checks (tests/browser/phone)
#
# BAR_WEB_HOST_CDP   host Chrome's DevTools address, required for host runs: http://<host IP>:9222
#                    (an IP: Chrome rejects a Host header that is a name); --cdp <url> overrides it
# Exit codes: 0 passed, 1 failed, 2 usage, 3 pending (host Chrome not running).

set -euo pipefail
source "$(dirname "$0")/lib.sh"

HELPER="$(cd "$(dirname "$0")/../tests/browser" && pwd)"
PAGES="$(cd "$(dirname "$0")/../pages" && pwd)" # the site builder, which the checks import

# Dies when the system lacks packages BROWSER needs.
require_system_packages() {
  local browser=$1 missing
  missing=$("$HELPER/node_modules/.bin/playwright-core" install-deps --dry-run "$browser") ||
    die "missing system packages for $browser ($(grep -c '^  ' <<<"$missing") of them):" \
      "sudo $HELPER/node_modules/.bin/playwright-core install-deps $browser"
}

require_browser_deps() {
  require_system_packages chromium-headless-shell
}

ensure_headless_chromium() {
  require_browser_deps
  "$HELPER/node_modules/.bin/playwright-core" install --only-shell --no-progress chromium >&2
}

chosen_browser() {
  local prev=chromium arg
  for arg in "$@"; do
    [[ $prev == --browser ]] && { echo "$arg"; return; }
    prev=$arg
  done
  echo chromium
}

ensure_other_browser() {
  local browser=$1
  require_system_packages "$browser"
  "$HELPER/node_modules/.bin/playwright-core" install --no-progress "$browser" >&2
}

wants_headless() {
  local arg
  for arg in "$@"; do
    [[ $arg == --headless || $arg == --selftest ]] && return 0
  done
  return 1
}

selftest() {
  npm --prefix "$HELPER" run --silent test:headless
}

clean_old_profiles() {
  local runs
  runs="$(bar_web_root)/runs"
  [[ -d $runs ]] || return 0
  find "$runs" -mindepth 2 -maxdepth 2 -type d -name profile -mtime +3 -prune -exec rm -rf {} +
}

main() {
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$(bar_web_root)/cache/playwright}"
  export npm_config_cache="${npm_config_cache:-$(bar_web_root)/cache/npm}"
  ensure_npm_packages "$HELPER"
  ensure_npm_packages "$PAGES"
  clean_old_profiles
  if wants_headless "$@"; then
    case $(chosen_browser "$@") in
      firefox) ensure_other_browser firefox ;;
      webkit) ensure_other_browser webkit ;;
      *) ensure_headless_chromium ;;
    esac
  fi
  if [[ " $* " == *" --profile-usage "* || " $* " == *" --profile-clean "* ]]; then
    exec node "$HELPER/src/host-profile-cli.ts" "$@"
  elif [[ ${1:-} == --selftest ]]; then
    selftest
  elif [[ ${1:-} == --site-check ]]; then
    shift
    [[ " $* " == *" --host "* ]] || ensure_headless_chromium
    exec node "$HELPER/src/check-site.ts" "$@"
  elif [[ ${1:-} == --phone ]]; then
    shift
    [[ " $* " == *" --host "* ]] || ensure_headless_chromium
    exec node "$HELPER/phone/cli.ts" "$@"
  else
    exec node "$HELPER/src/cli.ts" "$@"
  fi
}

main "$@"
