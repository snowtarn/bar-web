#!/usr/bin/env bash
# The recorder as the contribute page runs it: the objects of a recording build for Node
# (scripts/build-recorder.sh) linked once more, as a module for browsers. Same objects, so the
# same simulation and the same recording to the byte. The folder is a web build that
# scripts/package-engine.sh packs (WASM_BUILD_DIR=OUT), which a site then names with
# build-site.sh --engine-recorder.
#
# Usage: scripts/link-web-recorder.sh NODE_BUILD OUT
#   NODE_BUILD   the recording build's folder, with its objects
#   OUT          a new folder

set -euo pipefail
source "$(dirname "$0")/lib.sh"

# What a web build links with in place of Node's file system (engine/versions/*/recoil.patch,
# RECOIL_WASM_ENV web).
NODE_FLAG=-sNODERAWFS=1
WEB_FLAGS="-sENVIRONMENT=web,worker -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createSpringHeadless -lworkerfs.js -sEXPORTED_RUNTIME_METHODS=FS,WORKERFS,wasmMemory"
SCRIPT=spring-headless.js

link_command() {
  local build=$1 out=$2 command
  command=$(ninja -C "$build" -t commands "$SCRIPT" | tail -n 1)
  [[ $command == *"$NODE_FLAG"* ]] || die "$build is not a build for Node"
  [[ $command == *recorder/* ]] || die "$build has no recorder"
  command=${command//$NODE_FLAG/$WEB_FLAGS}
  echo "${command//-o $SCRIPT/-o $out/$SCRIPT}"
}

# What package-engine.sh reads beside the script and the program. A recorder has no AIs.
link_data() {
  local build=$1 out=$2
  ln -s "$build/base" "$out/base"
  mkdir "$out/AI"
  cp "$build/CMakeCache.txt" "$build/VERSION" "$out/"
  sed "s|$build|$out|g" "$build/springsettings.cfg" >"$out/springsettings.cfg"
}

main() {
  [[ $# == 2 ]] || die "usage: $0 NODE_BUILD OUT"
  local build out command
  build=$(realpath "$1")
  out=$(realpath -m "$2")
  [[ ! -e $out ]] || die "$out exists"
  command=$(link_command "$build" "$out")
  mkdir -p "$out"
  (cd "$build" && nice -n 10 bash -c "$command")
  link_data "$build" "$out"
  log "$out ($(stat -c %s "$out/spring-headless.wasm") bytes)"
}

main "$@"
