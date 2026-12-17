# Helpers for scripts that serve pages from a site of links to the repository. Sourced after lib.sh.
# shellcheck shell=bash

PAGE_SITE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

build_renderer_packages() {
  local package dir
  for package in "$@"; do
    dir="$PAGE_SITE_REPO/renderer/ts/$package"
    ensure_npm_packages "$dir"
    npm --prefix "$dir" run --silent build
  done
}

# link_renderer SITE PACKAGE...
link_renderer() {
  local site=$1 package
  shift
  for package in "$@"; do
    mkdir -p "$site/renderer/ts/$package"
    ln -s "$PAGE_SITE_REPO/renderer/ts/$package/dist" "$site/renderer/ts/$package/dist"
  done
}

# link_test_site SITE PACKAGE...
link_test_site() {
  local site=$1 sub
  shift
  [[ ! -e $site ]] || die "$site exists already: give a new --out"
  mkdir -p "$site/content"
  ln -s "$PAGE_SITE_REPO/tests" "$site/tests"
  ln -s "$PAGE_SITE_REPO/pages" "$site/pages"
  link_renderer "$site" "$@"
  for sub in pool packages rapid; do
    ln -s "$(bar_web_root)/data/content/$sub" "$site/content/$sub"
  done
}

# save_report_pngs REPORT DIR FILTER: FILTER yields [name, PNG data URL] pairs.
save_report_pngs() {
  local report=$1 dir=$2 filter=$3 name data
  while IFS=$'\t' read -r name data; do
    base64 -d <<<"${data#data:image/png;base64,}" >"$dir/$name.png"
  done < <(jq -r "$filter | @tsv" "$report")
}
