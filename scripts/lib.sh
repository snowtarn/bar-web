# Shared helpers for the bar-web scripts. Source it, don't run it.
# shellcheck shell=bash

source "$(dirname "${BASH_SOURCE[0]}")/engine-lib.sh"

# The block's layout version: what recordings carry, and the key of the kept recorder builds.
layout_version() {
  interface_constant LAYOUT_VERSION
}

# The local file of a replay that `replay fetch` fetched, from its cached details. Empty when none.
fetched_replay_file() {
  local details name
  details="$(bar_web_root)/cache/bar-api/$1.json"
  [[ -f $details ]] || return 0
  name=$(jq -r '.fileName // empty' "$details")
  [[ -z $name ]] || echo "$(bar_web_root)/data/replays/$name"
}

# write_local_details SITE ID FOLDER: replays/ID.json in SITE naming the recording served at
# /FOLDER/, so the watch page finds it by id (pages/shared/replay-lookup.mjs).
write_local_details() {
  node "$(dirname "${BASH_SOURCE[0]}")/../tests/browser/src/local-replay.ts" "$@"
}

heavy_lock_file() {
  echo "${HEAVY_LOCK_FILE:-$(bar_web_root)/locks/heavy.lock}"
}

# Runs the command holding the heavy lock. Runs at once when a caller holds it already: an outer
# `flock heavy.lock ...` or with_heavy_lock. The command does not inherit the lock's descriptor,
# so nothing it leaves running holds the lock.
with_heavy_lock() {
  local file
  file=$(heavy_lock_file)
  if [[ ${HEAVY_LOCK_HELD:-} == "$file" ]] || lock_inherited "$file"; then
    "$@"
    return
  fi
  mkdir -p "$(dirname "$file")"
  (
    flock -n 9 || { log "waiting for the heavy lock ($file)"; flock 9; }
    HEAVY_LOCK_HELD=$file
    export HEAVY_LOCK_HELD
    "$@" 9>&-
  ) 9>>"$file"
}

# Whether this shell has the file open, as a command run by `flock FILE command` has.
lock_inherited() {
  local fd file
  file=$(realpath -m "$1")
  for fd in /proc/"$BASHPID"/fd/*; do
    [[ $(readlink "$fd") != "$file" ]] || return 0
  done
  return 1
}

# Use as VAR=$(option_value "$@"), then shift 2. Dies when the option has no value.
option_value() {
  [[ $# -ge 2 && $2 != --* ]] || die "$1 needs a value"
  echo "$2"
}

build_page_packages() {
  local repo package
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  for package in renderer/ts/{scene,webgpu,assets,stream,webgl2} tools/bar-net; do
    ensure_npm_packages "$repo/$package"
    npm --prefix "$repo/$package" run --silent build
  done
}

# Extracts a map archive once into $BAR_WEB_ROOT/cache/maps/<archive>, with files.txt listing
# its files, and prints the folder. The archive is untrusted: only unpack it. Dies on failure, as
# callers use it in a command substitution, where set -e does not reach.
extracted_map() {
  local archive=$1 dir tmp
  [[ -f $archive ]] || die "no map archive at $archive"
  dir="$(bar_web_root)/cache/maps/$(basename "$archive")"
  if [[ ! -f $dir/files.txt ]]; then
    tmp="$dir.partial.$$"
    "$(dirname "${BASH_SOURCE[0]}")/extract-map.sh" "$archive" "$tmp" >&2 ||
      { rm -rf "$tmp"; die "could not extract $archive"; }
    (cd "$tmp" && find . -type f -printf '%P\n' | sort >"../$(basename "$tmp").files")
    mv "$tmp.files" "$tmp/files.txt"
    rm -rf "$dir"
    mv "$tmp" "$dir"
  fi
  echo "$dir"
}

# replay_tool <command> [options]. Builds the scene package first, which the tool reads.
replay_tool() {
  local repo tool
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  tool="$repo/tools/replay"
  ensure_npm_packages "$tool" >&2
  ensure_npm_packages "$repo/renderer/ts/scene" >&2
  npm --prefix "$repo/renderer/ts/scene" run --silent build >&2
  node "$tool/src/cli.ts" "$@"
}
