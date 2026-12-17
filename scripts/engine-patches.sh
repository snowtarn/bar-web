#!/usr/bin/env bash
# The engine patch series: one patch per repository in engine/versions/<version>/ (the
# superproject, rts/lib/streflop, tools/pr-downloader), plain diffs against
# upstream's release tag in its upstream.txt and the submodule
# commits that tag pins, and BARb's own series in engine/barb/<version>/ (two patches to
# AI/Skirmish/BARb, applied in turn: generic-wrappers.patch, written by
# scripts/barb-patch.sh, then barb.patch, written by hand; only a build with
# BARb compiles them, see engine/README.md). Self-contained: the superproject's patch also adds the
# wasm platform and build as new files, so a patched tree builds a plain wasm
# engine with the toolchain file rts/build/cmake/Wasm/Toolchain.cmake.
#
# Usage: scripts/engine-patches.sh <command> ...
#   apply <engine checkout>
#       Apply the series with `git apply --index` in each repository, so new files
#       are tracked and export-tree.sh copies them. Nothing is committed. The
#       checkout must be at the tag's commit, its submodules at the commits the
#       tag pins, and without local changes. A patch that does not apply stops
#       with the checkout possibly half patched: start again from a fresh one.
#   export <engine clone> [branch]   (default web/seams)
#       Write the series from a fork branch: the superproject's changes against
#       the tag, without .gitmodules and the submodule pointers, and each
#       submodule's changes between the commit the tag pins and the commit the
#       branch pins. The clone needs the tag, the branch and both submodules'
#       fork commits.
#   check [--fork BRANCH] <engine clone>
#       Apply each patch to the pinned commit's tree in a temporary index (no
#       checkout); fails when one no longer applies. With --fork, also prove that
#       the patched trees equal the branch byte for byte: the superproject
#       (except .gitmodules and the submodule pointers) and each submodule at
#       the commit the branch pins (BARb's series has no fork: only applied).
#   ENGINE_VERSION=...       the engine version (scripts/engine-versions.sh; default: engine/default-version.txt)
#   ENGINE_PATCHES_DIR=...   the series' folder (default engine/versions/<version>)
#   BARB_PATCHES_DIR=...     BARb's series' folder (default engine/barb/<version>; BARb is
#                            left alone when it holds no barb.patch)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/engine-lib.sh"

PATCHES_DIR=$(series_dir)
BARB_PATCHES_DIR=$(barb_series_dir)
SUBMODULES=(rts/lib/streflop tools/pr-downloader)
# BARb (BAR's skirmish AI, a submodule too): its series is not exported from a
# fork but generated and written by hand (engine/barb/README.md).
BARB=AI/Skirmish/BARb
# Superproject paths the series leaves to the submodules' own patches.
SUBMODULE_PATHS=(.gitmodules "${SUBMODULES[@]}" "$BARB")

usage() {
  die "usage: $0 apply <engine checkout> | export <engine clone> [branch] | check [--fork BRANCH] <engine clone>"
}

has_barb_patch() {
  [[ -f $BARB_PATCHES_DIR/barb.patch ]]
}

# BARb's patches in the order they apply (the generated one, when there is one, first).
barb_patches() {
  local generated=$BARB_PATCHES_DIR/generic-wrappers.patch
  if [[ -f $generated ]]; then printf '%s ' "$generated"; fi
  echo "$BARB_PATCHES_DIR/barb.patch"
}

# The submodules the series patches.
patched_submodules() {
  printf '%s\n' "${SUBMODULES[@]}"
  if has_barb_patch; then echo "$BARB"; fi
}

# "<path in the engine checkout> <patch file>...", the superproject first.
patch_targets() {
  echo ". $PATCHES_DIR/recoil.patch"
  echo "rts/lib/streflop $PATCHES_DIR/streflop.patch"
  echo "tools/pr-downloader $PATCHES_DIR/pr-downloader.patch"
  if has_barb_patch; then echo "$BARB $(barb_patches)"; fi
}

upstream_value() {
  sed -n "s/^$1 //p" "$PATCHES_DIR/upstream.txt"
}

# The commit a submodule is pinned to in a superproject commit.
gitlink() {
  git -C "$1" rev-parse "$2:$3"
}

# A path for a temporary git index (git creates the file).
temp_index() {
  local index
  index=$(mktemp)
  rm -f "$index"
  echo "$index"
}

# --- apply

check_clean() {
  [[ -z $(git -C "$1" status --porcelain --ignore-submodules=all) ]] || die "$1 has local changes"
}

check_pins() {
  local engine=$1 commit sub
  commit=$(upstream_value commit)
  [[ $(git -C "$engine" rev-parse HEAD) == "$commit" ]] ||
    die "$engine is not at $(upstream_value tag) ($commit)"
  while read -r sub; do
    [[ $(git -C "$engine/$sub" rev-parse HEAD) == "$(gitlink "$engine" "$commit" "$sub")" ]] ||
      die "$engine/$sub is not at the commit the tag pins"
    check_clean "$engine/$sub"
  done < <(patched_submodules)
  check_clean "$engine"
}

cmd_apply() {
  (($# == 1)) || usage
  local engine=$1 path patches patch
  check_pins "$engine"
  while read -r path patches; do
    for patch in $patches; do
      git -C "$engine/$path" apply --index --whitespace=nowarn "$patch" ||
        die "$(basename "$patch") does not apply to $path"
      log "applied $(basename "$patch") to $path"
    done
  done < <(patch_targets)
}

# --- export

header() {
  printf '# %s: %s..%s\n# Written by scripts/engine-patches.sh export; applied by scripts/engine-patches.sh apply.\n\n' "$@"
}

superproject_patch() {
  local clone=$1 base=$2 branch=$3 excludes=() path
  for path in "${SUBMODULE_PATHS[@]}"; do
    excludes+=(":(exclude)$path")
  done
  header recoil "$(upstream_value tag)" "$branch"
  git -C "$clone" diff --binary --full-index --no-color "$base" "$branch" -- . "${excludes[@]}"
}

submodule_patch() {
  local clone=$1 base=$2 branch=$3 sub=$4 from to
  from=$(gitlink "$clone" "$base" "$sub")
  to=$(gitlink "$clone" "$branch" "$sub")
  header "$sub" "$from" "$to"
  git -C "$clone/$sub" diff --binary --full-index --no-color "$from" "$to"
}

cmd_export() {
  (($# == 1 || $# == 2)) || usage
  local clone=$1 branch=${2:-web/seams} base
  base=$(upstream_value commit)
  superproject_patch "$clone" "$base" "$branch" >"$PATCHES_DIR/recoil.patch"
  submodule_patch "$clone" "$base" "$branch" rts/lib/streflop >"$PATCHES_DIR/streflop.patch"
  submodule_patch "$clone" "$base" "$branch" tools/pr-downloader >"$PATCHES_DIR/pr-downloader.patch"
  log "wrote the patches from $branch ($(git -C "$clone" rev-parse --short "$branch"))"
}

# --- check

# The tree id of <commit>'s tree with <patch>... applied in turn, in repository <dir>.
patched_tree() {
  local dir=$1 commit=$2 index patch
  shift 2
  index=$(temp_index)
  GIT_INDEX_FILE=$index git -C "$dir" read-tree "$commit"
  for patch in "$@"; do
    GIT_INDEX_FILE=$index git -C "$dir" apply --cached --whitespace=nowarn "$patch" ||
      { rm -f "$index"; die "$(basename "$patch") does not apply to $dir at $commit"; }
  done
  GIT_INDEX_FILE=$index git -C "$dir" write-tree
  rm -f "$index"
}

# The tree id of <branch> with the superproject's submodule paths set as in <base>.
fork_tree() {
  local clone=$1 branch=$2 base=$3 index path
  index=$(temp_index)
  GIT_INDEX_FILE=$index git -C "$clone" read-tree "$branch"
  for path in "${SUBMODULE_PATHS[@]}"; do
    git -C "$clone" ls-tree "$base" -- "$path" |
      GIT_INDEX_FILE=$index git -C "$clone" update-index --index-info
  done
  GIT_INDEX_FILE=$index git -C "$clone" write-tree
  rm -f "$index"
}

check_one() {
  local clone=$1 fork=$2 path=$3 base dir commit got want names
  shift 3
  base=$(upstream_value commit)
  if [[ $path == . ]]; then
    dir=$clone commit=$base
  else
    dir=$clone/$path commit=$(gitlink "$clone" "$base" "$path")
  fi
  got=$(patched_tree "$dir" "$commit" "$@")
  names=$(basename -a "$@" | paste -sd ' ')
  if [[ -z $fork || $path == "$BARB" ]]; then
    log "$path: $names applied cleanly"
    return
  fi
  if [[ $path == . ]]; then
    want=$(fork_tree "$clone" "$fork" "$base")
  else
    want=$(git -C "$dir" rev-parse "$(gitlink "$clone" "$fork" "$path")^{tree}")
  fi
  [[ $got == "$want" ]] || die "$path: patched tree $got differs from $fork's $want"
  log "$names on $path equals $fork (tree $got)"
}

cmd_check() {
  local fork=
  if [[ ${1:-} == --fork ]]; then
    (($# >= 2)) || usage
    fork=$2
    shift 2
  fi
  (($# == 1)) || usage
  local path patches
  while read -r path patches; do
    # shellcheck disable=SC2086 # the patch files, one word each
    check_one "$1" "$fork" "$path" $patches
  done < <(patch_targets)
}

main() {
  (($# >= 1)) || usage
  local command=$1
  shift
  case $command in
    apply) cmd_apply "$@" ;;
    export) cmd_export "$@" ;;
    check) cmd_check "$@" ;;
    *) usage ;;
  esac
}

main "$@"
