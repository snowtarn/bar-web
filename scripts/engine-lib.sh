# The helpers the site engine's build reads (scripts/build-site-engine.sh and what it runs), kept
# apart from lib.sh so that scripts/engine-key.sh hashes only these: a change to lib.sh's other
# helpers does not rebuild the engine. lib.sh sources this file. Source it, don't run it.
# shellcheck shell=bash

# Root of the VM workspace (repos, data, cache, runs, locks).
bar_web_root() {
  echo "${BAR_WEB_ROOT:-$HOME/bar-web}"
}

# The Recoil checkout the scripts build and read from.
recoil_dir() {
  echo "${RECOIL_DIR:-$(bar_web_root)/repos/recoil}"
}

# This repository's root.
engine_repo() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd
}

# The engine versions this repository supports, oldest first: the upstream release tags with a
# patch series in engine/versions/<tag>/.
engine_versions() {
  find "$(engine_repo)/engine/versions" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -V
}

# The default engine version (engine/default-version.txt): what a game of our own runs and what
# a script works on unless told otherwise. Not always the newest: the one most of BAR's players run.
default_engine_version() {
  local version
  version=$(tr -d '[:space:]' <"$(engine_repo)/engine/default-version.txt")
  echo "$version"
}

# The engine version a script works on: ENGINE_VERSION, else the default one. A version without a
# series is refused.
engine_version() {
  local version=${ENGINE_VERSION:-$(default_engine_version)}
  [[ -n $version && -d $(engine_repo)/engine/versions/$version ]] ||
    die "engine version '${version}' has no series in engine/versions/"
  echo "$version"
}

# The engine's patch series of the version (upstream.txt and one patch per repository):
# ENGINE_PATCHES_DIR, else engine/versions/<version>/.
series_dir() {
  [[ -z ${ENGINE_PATCHES_DIR:-} ]] || { echo "$ENGINE_PATCHES_DIR"; return; }
  local version
  version=$(engine_version) || return 1
  echo "$(engine_repo)/engine/versions/$version"
}

# BARb's series of the version: BARB_PATCHES_DIR, else engine/barb/<version>/ (absent: the
# version has none). Apart from the engine's, so that a recording's sources leave it out.
barb_series_dir() {
  [[ -z ${BARB_PATCHES_DIR:-} ]] || { echo "$BARB_PATCHES_DIR"; return; }
  local version
  version=$(engine_version) || return 1
  echo "$(engine_repo)/engine/barb/$version"
}

# Git pathspecs of the engine folder as the version's builds read it: all of engine/ but the
# other versions' series, so that a change to one version's series changes only its own keys,
# and the default version's file, which no build reads.
engine_pathspecs() {
  local version other
  version=$(engine_version) || return 1
  echo engine
  echo ":(exclude)engine/default-version.txt"
  for other in $(engine_versions); do
    [[ $other == "$version" ]] || printf ':(exclude)engine/versions/%s\n:(exclude)engine/barb/%s\n' "$other" "$other"
  done
}

# The value of field $1 in the series' upstream.txt (`<field> <value>` lines).
upstream_field() {
  local dir
  dir=$(series_dir) || return 1
  sed -n "s/^$1 //p" "$dir/upstream.txt"
}

# A version this repository's render interface defines (interface/src/definition/version.ts):
# NAME is LAYOUT_VERSION or LIVE_VERSION.
interface_constant() {
  local repo
  repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  sed -n "s/^export const $1 = \([0-9][0-9]*\);.*/\1/p" "$repo/interface/src/definition/version.ts"
}

# The live version: the engine page's handshake with the engine (the locator and the command
# ring), and the key of the kept web builds.
live_version() {
  interface_constant LIVE_VERSION
}

# The engine source tree a build directory was configured from.
source_dir() {
  sed -n 's/^CMAKE_HOME_DIRECTORY:INTERNAL=//p' "$1/CMakeCache.txt"
}

# The build's springsettings.cfg with its build and source paths moved to the mounts.
rewrite_settings() {
  local build=$1 src=$2
  sed -e "s|$src/cont|/cont|g" -e "s|$build|/engine|g" "$build/springsettings.cfg"
}

# A copy of the engine wasm without DWARF (the code is unchanged), made once per build.
stripped_wasm() {
  local build=$1 stripped=$1/stripped/spring-headless.wasm
  if [[ ! $stripped -nt $build/spring-headless.wasm ]]; then
    mkdir -p "$(dirname "$stripped")"
    "$(bar_web_root)/cache/emsdk/${EMSDK_VERSION:-7.0.1}/upstream/bin/llvm-strip" --strip-debug \
      -o "$stripped" "$build/spring-headless.wasm"
  fi
  echo "$stripped"
}

# The wasm64 web build (WASM_ENV=web scripts/build-wasm.sh) the engine viewer's scripts
# use: WASM_BUILD_DIR, else the one kept for this repository's live version.
web_build_dir() {
  echo "${WASM_BUILD_DIR:-$(bar_web_root)/builds/live$(live_version)/wasm64-web}"
}

# The wasm64 web build with BARb linked (WASM_AIS=barb), which the skirmish page loads for a game
# against BARb: BARB_WASM_BUILD_DIR, else the one kept beside the engine's for the live version.
barb_web_build_dir() {
  echo "${BARB_WASM_BUILD_DIR:-$(bar_web_root)/builds/live$(live_version)/wasm64-web-barb}"
}

die() {
  echo "error: $*" >&2
  exit 1
}

log() {
  echo "==> $*" >&2
}

# True when the package's node_modules was installed from its current package-lock.json.
npm_packages_current() {
  [[ $1/node_modules/.package-lock.json -nt $1/package-lock.json ]]
}

# Installs the package's locked dependencies unless they are current. Concurrent
# callers take turns: `npm ci` deletes node_modules first, which breaks anything
# running from it at the same time.
ensure_npm_packages() {
  local dir=$1
  npm_packages_current "$dir" && return 0
  (
    flock 9
    npm_packages_current "$dir" || npm --prefix "$dir" ci --no-audit --no-fund --loglevel=error
  ) 9<"$dir/package-lock.json"
}
