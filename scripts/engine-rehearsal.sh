#!/usr/bin/env bash
# Would our port work on another engine release? Tries it in a folder of its own and prints one
# line per step, stopping at the first that fails:
#   patches   our patch series applies to the release (scripts/engine-source.sh)
#   build     the engine with our module compiles for wasm64 under Node (scripts/build-wasm.sh)
#   sync      upstream's sync test ends with the digest of upstream's own build of the release
#   replay    a short battle recorded by upstream's build plays with our recorder on, every
#             frame's checksum the same
# Nothing of the repository, its pins or the kept builds changes, and nothing is published.
# node pages/drift/engine-cli.mjs names the releases there are.
#
# Usage: scripts/engine-rehearsal.sh <release tag>
#   ENGINE_VERSION   the series to try (default: the release's own if there is one, else the newest)
#   REHEARSAL_DIR    the work folder, must not exist yet (default $BAR_WEB_ROOT/runs/<date>-rehearsal-<tag>);
#                    keeps the logs, and the source and the builds when a step fails
#   ENGINE_MIRROR    as for engine-source.sh (default: clone from upstream)
#   MIN_FREE_DISK_GB free disk needed at the start (default 20)
#   NINJA_FLAGS, WASM_LTO   as for build-wasm.sh (NINJA_FLAGS="-k 0" compiles on after an
#                    error, to see them all; WASM_LTO default 1, as the site's engine has it)

set -euo pipefail
SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPTS/lib.sh"

STEPS=(patches build sync replay)
TAG=
WORK=
FAILED=

usage() {
  die "usage: $0 <release tag>"
}

# The series to try on the release.
version_to_try() {
  local version=${ENGINE_VERSION:-}
  [[ -n $version || ! -d $(engine_repo)/engine/versions/$TAG ]] || version=$TAG
  echo "${version:-$(engine_versions | tail -n 1)}"
}

# The commit of the release's tag at address $1; an annotated tag's is on its peeled line, the last.
tag_commit() {
  git ls-remote "$1" "refs/tags/$TAG" "refs/tags/$TAG^{}" | tail -n 1 | cut -f1
}

# A copy of the series as if it were written for the release: what the other scripts then work on.
retarget_series() {
  local url commit
  url=$(upstream_field url)
  commit=$(tag_commit "$url")
  [[ -n $commit ]] || die "$url has no release $TAG"
  cp -r "$(series_dir)" "$WORK/series"
  printf 'url %s\ntag %s\ncommit %s\n' "$url" "$TAG" "$commit" >"$WORK/series/upstream.txt"
  export ENGINE_PATCHES_DIR=$WORK/series
}

step_patches() {
  "$SCRIPTS/engine-source.sh" "$WORK/source"
  echo "the $ENGINE_VERSION series applies"
}

step_build() {
  RECOIL_DIR=$WORK/source WASM_BUILD_DIR=$WORK/build WASM_ARCH=wasm64 WASM_ENV=node \
    WASM_AIS=nullai WASM_LTO=${WASM_LTO:-1} "$SCRIPTS/build-wasm.sh"
  echo "compiles for wasm64"
}

step_sync() {
  local native ours
  "$SCRIPTS/fetch-native-engine.sh" "$TAG" "$WORK/native"
  native=$("$SCRIPTS/run-synctest.sh" "$WORK/native/spring-headless" "$WORK/source" "$WORK/synctest-native")
  ours=$(WASM_BUILD_DIR=$WORK/build PR_DOWNLOADER=$WORK/native/pr-downloader \
    "$SCRIPTS/run-synctest.sh" "$SCRIPTS/wasm-headless.sh" "$WORK/source" "$WORK/synctest-wasm")
  [[ $ours == "$native" ]] || die "digest $ours, upstream's build has $native"
  echo "digest $ours, as upstream's build"
}

step_replay() {
  local battle=$WORK/battle/benchmark-standard
  replay_tool benchmark-make --engine "$WORK/native/spring-headless" --out "$WORK/battle" standard
  replay_tool record --recorder "$WORK/build" --work "$WORK/recording" "$battle.sdfz"
  replay_tool verify "$WORK/recording/engine" "$battle.sdfz" --reference "$battle.checksums.txt"
}

# The steps that run engines take the machine's heavy lock.
run_step() {
  case $1 in
    sync | replay) with_heavy_lock "step_$1" ;;
    *) "step_$1" ;;
  esac
}

verdict() {
  printf '%-8s %-9s %s\n' "$@"
}

# What a failed step's log $1 says about why, its first errors, with paths under the work folder.
reason() {
  { grep -m 3 -E '(^|: )(fatal )?error: |^Error: |^CMake Error' "$1" || tail -n 1 "$1"; } |
    sed "s|$WORK/||g" | cut -c1-300
}

# Runs step $1 and prints its line; a failure goes to FAILED. Never call it in a condition: the
# step's `set -e` would be off there.
try_step() {
  local step=$1 log=$WORK/$1.log start=$SECONDS status
  set +e
  (set -e; run_step "$step") >"$log" 2>&1
  status=$?
  set -e
  if ((status == 0)); then
    verdict "$step" ok "$(tail -n 1 "$log") ($((SECONDS - start)) s)"
  else
    FAILED=$step
    verdict "$step" FAILED "after $((SECONDS - start)) s, log $log"
    reason "$log" | sed 's/^/         /'
  fi
}

rehearse() {
  local step
  for step in "${STEPS[@]}"; do
    if [[ -z $FAILED ]]; then
      try_step "$step"
    else
      printf '%-8s not tried\n' "$step"
    fi
  done
}

main() {
  (($# == 1)) || usage
  TAG=$1
  WORK=$(realpath -m "${REHEARSAL_DIR:-$(bar_web_root)/runs/$(date +%F)-rehearsal-$TAG}")
  [[ ! -e $WORK ]] || die "$WORK exists already"
  ENGINE_VERSION=$(version_to_try)
  export ENGINE_VERSION
  mkdir -p "$WORK"
  "$SCRIPTS/check-disk.sh" "${MIN_FREE_DISK_GB:-20}" "$WORK" >&2
  retarget_series
  echo "our $ENGINE_VERSION series on $TAG, in $WORK"
  rehearse
  [[ -z $FAILED ]] || die "$TAG does not work yet; $WORK keeps the source and the builds"
  rm -rf "$WORK/source" "$WORK/build" "$WORK/native" "$WORK/recording/raw.gz"
  echo "$TAG works"
}

main "$@"
