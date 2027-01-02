#!/usr/bin/env bash
# The site engine package's key: `<engine tag>-i<live version>-<hash>`, the hash being the
# first 16 hex digits of a SHA-256 over every tracked input of build-site-engine.sh, without the
# files of engine/ that no page's build reads (NOT_IN_PACKAGE). Same key, same package. The BARb package's key ends in -barb,
# the light engine's in -light, the contribute page's recorder's (build-web-recorder.sh) in -recorder.
#
# Usage: scripts/engine-key.sh [--barb | --light | --recorder | --list]   (--list prints the tracked input files)

set -euo pipefail
source "$(dirname "$0")/engine-lib.sh"

REPO="$(cd "$(dirname "$0")/.." && pwd)"

INPUTS=(
  interface/src/definition/version.ts
  pages/player/replay/stand-in.mjs
  pages/site/engine-package.ts
  pages/site/lean-content.ts
  pages/site/zip-rewrite.ts
  scripts/build-site-engine.sh
  scripts/build-wasm-deps.sh
  scripts/build-wasm.sh
  scripts/engine-patches.sh
  scripts/engine-source.sh
  scripts/install-emsdk.sh
  scripts/engine-lib.sh
  scripts/package-engine.sh
)

# The recorder is compiled for Node and native builds only (engine/RecoilModule.cmake).
NOT_IN_PACKAGE=(
  ':(exclude)engine/recorder'
  ':(exclude)engine/recoil/recorder'
  ':(exclude)engine/tests'
  ':(exclude)engine/wasm/node'
  ':(exclude)engine/recoil/surface.txt'
  ':(exclude)engine/*.md'
)

# The contribute page's recorder: the recorder is in this one.
with_recorder() {
  export ENGINE_EDITION=light
  NOT_IN_PACKAGE=(':(exclude)engine/tests' ':(exclude)engine/recoil/surface.txt' ':(exclude)engine/*.md')
  INPUTS+=(
    scripts/build-recorder.sh
    scripts/build-web-recorder.sh
    scripts/light-recorder.patch
    scripts/link-web-recorder.sh
    scripts/pack-recorder.sh
    scripts/release-light-recorder.sh
    scripts/release-recorder.sh
  )
}

# git ls-files of the inputs, with the options given.
list_inputs() {
  local engine
  mapfile -t engine < <(engine_pathspecs)
  git -C "$REPO" ls-files "$@" -- "${engine[@]}" "${NOT_IN_PACKAGE[@]}" "${INPUTS[@]}"
}

inputs_hash() {
  list_inputs -z | sort -z | (cd "$REPO" && xargs -0 sha256sum) | sha256sum | cut -c1-16
}

main() {
  local suffix=
  case "$*" in
    "") ;;
    --barb) suffix=-barb ;;
    --light) suffix=-light; export ENGINE_EDITION=light ;;
    --recorder) suffix=-recorder; with_recorder ;;
    --list) list_inputs | sort; return ;;
    *) die "usage: $0 [--barb | --light | --recorder | --list]" ;;
  esac
  local tag
  tag=$(upstream_field tag)
  [[ -n $tag ]] || die "$(series_dir)/upstream.txt names no tag"
  echo "$tag-i$(live_version)-$(inputs_hash)$suffix"
}

main "$@"
