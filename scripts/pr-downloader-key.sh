#!/usr/bin/env bash
# A pr-downloader release's key: `<engine tag>-<hash>`, the hash being the first 16 hex digits of
# a SHA-256 over what the program is made from: the engine version's upstream.txt (the tag that
# pins the submodule), its pr-downloader.patch, and the script that builds it, which names the
# libraries' commit and the compiler. Same key, same program (docs/releases.md).
#
# Usage: scripts/pr-downloader-key.sh   (ENGINE_VERSION: the engine version, by default the default)

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

inputs_hash() {
  local series
  series=$(series_dir)
  cat "$series/upstream.txt" "$series/pr-downloader.patch" \
    "$(engine_repo)/scripts/release-pr-downloader.sh" | sha256sum | cut -c1-16
}

main() {
  (($# == 0)) || die "usage: $0"
  local tag
  tag=$(upstream_field tag)
  [[ -n $tag ]] || die "$(series_dir)/upstream.txt names no tag"
  echo "$tag-$(inputs_hash)"
}

main "$@"
