#!/usr/bin/env bats

load helpers

git_quiet() {
  git -c protocol.file.allow=always -c user.name=t -c user.email=t@t -c init.defaultBranch=main "$@" >/dev/null 2>&1
}

# A tiny engine whose BARb submodule has one script file with registrations.
setup() {
  local barb="$BATS_TEST_TMPDIR/barb"
  mkdir -p "$barb/src/circuit/script"
  cp "$FIXTURES/barb-generic/Registrations.cpp" "$barb/src/circuit/script/"
  git_quiet init "$barb"
  git_quiet -C "$barb" add -A
  git_quiet -C "$barb" commit -m base
  ENGINE="$BATS_TEST_TMPDIR/engine"
  git_quiet init "$ENGINE"
  git_quiet -C "$ENGINE" submodule add "$barb" AI/Skirmish/BARb
  git_quiet -C "$ENGINE" commit -m upstream
  export ENGINE_PATCHES_DIR="$BATS_TEST_TMPDIR/patches" BARB_PATCHES_DIR="$BATS_TEST_TMPDIR/barb-patches"
  mkdir -p "$ENGINE_PATCHES_DIR" "$BARB_PATCHES_DIR"
  printf 'commit %s\n' "$(git -C "$ENGINE" rev-parse HEAD)" >"$ENGINE_PATCHES_DIR/upstream.txt"
  PATCH="$BARB_PATCHES_DIR/generic-wrappers.patch"
}

@test "writes the script's rewrite of BARb's script folder as a patch" {
  run "$SCRIPTS/barb-patch.sh" write "$ENGINE"
  [ "$status" -eq 0 ]
  grep -q '^+#include "script/ScriptGeneric.h"$' "$PATCH"
  grep -q '^+.*CIRCUIT_AS_METHOD(T, Get, asCALL_THISCALL)' "$PATCH"
  git -C "$ENGINE/AI/Skirmish/BARb" apply --check "$PATCH"
}

@test "the check passes on the written patch" {
  "$SCRIPTS/barb-patch.sh" write "$ENGINE"
  run "$SCRIPTS/barb-patch.sh" check "$ENGINE"
  [ "$status" -eq 0 ]
}

@test "the check fails on a patch changed by hand" {
  "$SCRIPTS/barb-patch.sh" write "$ENGINE"
  sed -i 's/CIRCUIT_AS_METHOD(T, Get/CIRCUIT_AS_METHOD(T, Other/' "$PATCH"
  run "$SCRIPTS/barb-patch.sh" check "$ENGINE"
  [ "$status" -ne 0 ]
  [[ $output == *"differs from the one its script writes"* ]]
}
