#!/usr/bin/env bash
# The engine source a recorder release is built from: upstream's release tag
# (engine/versions/<version>/upstream.txt) cloned with its submodules, checked against the commit the
# file names, the patch series applied (scripts/engine-patches.sh), and a VERSION file with
# the tag, so that the build reports it.
#
# Usage: scripts/engine-source.sh <engine dir>   (must not exist yet)
#   ENGINE_MIRROR=DIR   clone from a local checkout of upstream's repository instead (it needs
#                       the tag and its submodules checked out, as repos/recoil has them): the
#                       submodules come from the mirror's own, so nothing is fetched (one the
#                       mirror lacks, or whose checkout there lacks the commit the tag pins, from
#                       its own address)

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"


# Whether mirror $2 has a checkout of submodule $3 of checkout $1 with the commit $1 pins.
mirror_has() {
  local commit
  commit=$(git -C "$1" ls-tree HEAD "$3" | awk '{print $3}')
  [[ -e $2/$3/.git && -n $commit ]] && git -C "$2/$3" cat-file -e "$commit^{commit}" 2>/dev/null
}

# The submodules of checkout $1 (recursively) cloned from the matching checkouts under mirror $2;
# one the mirror has no checkout of, or whose checkout lacks the commit $1 pins, keeps the address
# .gitmodules gives it.
mirror_submodules() {
  local repo=$1 mirror=$2 name path
  [[ -f $repo/.gitmodules ]] || return 0
  git -C "$repo" submodule --quiet init
  while read -r name path; do
    ! mirror_has "$repo" "$mirror" "$path" || git -C "$repo" config "submodule.$name.url" "$mirror/$path"
  done < <(git -C "$repo" config -f .gitmodules --get-regexp '^submodule\..*\.path$' |
    sed 's/^submodule\.\(.*\)\.path /\1 /')
  git -C "$repo" -c protocol.file.allow=always submodule --quiet update
  while read -r path; do
    mirror_submodules "$repo/$path" "$mirror/$path"
  done < <(git -C "$repo" config -f .gitmodules --get-regexp '^submodule\..*\.path$' | cut -d' ' -f2)
}

clone() {
  local tag=$1 engine=$2 mirror
  if [[ -n ${ENGINE_MIRROR:-} ]]; then
    mirror=$(realpath "$ENGINE_MIRROR")
    git clone --quiet --branch "$tag" "$mirror" "$engine"
    mirror_submodules "$engine" "$mirror"
  else
    git clone --quiet --depth 1 --branch "$tag" --recurse-submodules --shallow-submodules \
      "$(upstream_field url)" "$engine"
  fi
}

main() {
  (($# == 1)) || die "usage: $0 <engine dir>"
  local engine=$1 tag commit
  [[ ! -e $engine ]] || die "$engine exists already"
  tag=$(upstream_field tag)
  commit=$(upstream_field commit)
  clone "$tag" "$engine"
  [[ $(git -C "$engine" rev-parse HEAD) == "$commit" ]] || die "tag $tag is not $commit"
  "$REPO/scripts/engine-patches.sh" apply "$engine"
  echo "$tag" >"$engine/VERSION"
  log "engine source: $tag ($commit) with the patch series"
}

main "$@"
