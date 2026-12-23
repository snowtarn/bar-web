#!/usr/bin/env bash
# Upstream's own Linux build of an engine release for this machine, from the release's files on
# GitHub, its digest checked: the reference a wasm build of the same release is compared with.
#
# Usage: scripts/fetch-native-engine.sh <release tag> <out-dir>   (out-dir must not exist yet)

set -euo pipefail
source "$(dirname "$0")/lib.sh"

RELEASES=https://api.github.com/repos/beyond-all-reason/RecoilEngine/releases/tags

asset_name() {
  case $(uname -m) in
    aarch64) echo "recoil_$1_arm64-linux.7z" ;;
    x86_64) echo "recoil_$1_amd64-linux.7z" ;;
    *) die "upstream has no build for $(uname -m)" ;;
  esac
}

# "<address> <sha256>" of the release's file for this machine.
asset() {
  local tag=$1 name
  name=$(asset_name "$tag")
  curl -fsS "$RELEASES/$tag" |
    jq -er --arg name "$name" '.assets[] | select(.name == $name)
      | "\(.browser_download_url) \(.digest | ltrimstr("sha256:"))"' ||
    die "release $tag has no $name"
}

main() {
  (($# == 2)) || die "usage: $0 <release tag> <out-dir>"
  local tag=$1 out=$2 found url digest
  [[ ! -e $out ]] || die "$out exists already"
  found=$(asset "$tag")
  read -r url digest <<<"$found"
  curl -fsSL -o "$out.7z" "$url"
  sha256sum --quiet -c <<<"$digest  $out.7z" || die "$url does not have the digest its release names"
  7z x -y -o"$out" "$out.7z" >/dev/null
  rm "$out.7z"
  log "upstream's build of $tag in $out"
}

main "$@"
