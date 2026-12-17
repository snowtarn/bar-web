#!/usr/bin/env bats

load helpers

# A tiny "upstream" engine with the two submodules, and a "fork" branch that changes
# a superproject file, adds one, and moves each submodule to a changed commit.
git_quiet() {
  git -c protocol.file.allow=always -c user.name=t -c user.email=t@t -c init.defaultBranch=main \
    -c advice.detachedHead=false "$@" >/dev/null 2>&1
}

make_repo() {
  git_quiet init "$1"
  echo "$2" >"$1/file.txt"
  git_quiet -C "$1" add -A
  git_quiet -C "$1" commit -m base
}

fork_submodule() {
  git_quiet -C "$ENGINE/$1" checkout -b fork
  echo "fork of $1" >>"$ENGINE/$1/file.txt"
  git_quiet -C "$ENGINE/$1" commit -am fork
}

setup() {
  make_repo "$BATS_TEST_TMPDIR/streflop" streflop
  make_repo "$BATS_TEST_TMPDIR/prd" prd
  make_repo "$BATS_TEST_TMPDIR/barb" barb
  ENGINE="$BATS_TEST_TMPDIR/engine"
  make_repo "$ENGINE" engine
  git_quiet -C "$ENGINE" submodule add "$BATS_TEST_TMPDIR/streflop" rts/lib/streflop
  git_quiet -C "$ENGINE" submodule add "$BATS_TEST_TMPDIR/prd" tools/pr-downloader
  git_quiet -C "$ENGINE" submodule add "$BATS_TEST_TMPDIR/barb" AI/Skirmish/BARb
  git_quiet -C "$ENGINE" commit -m upstream
  git_quiet -C "$ENGINE" tag 1.0
  export ENGINE_PATCHES_DIR="$BATS_TEST_TMPDIR/patches" BARB_PATCHES_DIR="$BATS_TEST_TMPDIR/barb-patches"
  mkdir -p "$ENGINE_PATCHES_DIR" "$BARB_PATCHES_DIR"
  printf 'tag 1.0\ncommit %s\n' "$(git -C "$ENGINE" rev-parse HEAD)" >"$ENGINE_PATCHES_DIR/upstream.txt"
  git_quiet -C "$ENGINE" checkout -b seams
  echo seam >>"$ENGINE/file.txt"
  echo new >"$ENGINE/added.txt"
  fork_submodule rts/lib/streflop
  fork_submodule tools/pr-downloader
  sed -i 's|streflop$|streflop-fork|' "$ENGINE/.gitmodules"
  git_quiet -C "$ENGINE" add -A
  git_quiet -C "$ENGINE" commit -m seams
  git_quiet -C "$ENGINE" checkout 1.0
  git_quiet -C "$ENGINE" submodule update
}

@test "the exported series equals the fork branch" {
  run "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  [ "$status" -eq 0 ]
  run "$SCRIPTS/engine-patches.sh" check --fork seams "$ENGINE"
  [ "$status" -eq 0 ]
  [[ $output == *"recoil.patch on . equals seams"* ]]
  [[ $output == *"streflop.patch on rts/lib/streflop equals seams"* ]]
}

@test "the series applies to a checkout of the tag, new files tracked" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  run "$SCRIPTS/engine-patches.sh" apply "$ENGINE"
  [ "$status" -eq 0 ]
  [ "$(cat "$ENGINE/rts/lib/streflop/file.txt")" = "$(printf 'streflop\nfork of rts/lib/streflop')" ]
  git -C "$ENGINE" ls-files --error-unmatch added.txt
  grep -q 'streflop$' "$ENGINE/.gitmodules"
}

# A patch of BARb's file.txt from line $1 to line $2.
barb_patch() {
  printf -- '--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-%s\n+%s\n' "$1" "$2" >"$BARB_PATCHES_DIR/$3"
}

@test "BARb is patched when the series has its patch" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  barb_patch barb "barb for wasm" barb.patch
  run "$SCRIPTS/engine-patches.sh" apply "$ENGINE"
  [ "$status" -eq 0 ]
  [[ $output == *"applied barb.patch to AI/Skirmish/BARb"* ]]
  [ "$(cat "$ENGINE/AI/Skirmish/BARb/file.txt")" = "barb for wasm" ]
}

@test "BARb's generated patch applies first, the hand-written one on top" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  barb_patch barb generated generic-wrappers.patch
  barb_patch generated "by hand" barb.patch
  run "$SCRIPTS/engine-patches.sh" check --fork seams "$ENGINE"
  [ "$status" -eq 0 ]
  [[ $output == *"AI/Skirmish/BARb: generic-wrappers.patch barb.patch applied cleanly"* ]]
  "$SCRIPTS/engine-patches.sh" apply "$ENGINE"
  [ "$(cat "$ENGINE/AI/Skirmish/BARb/file.txt")" = "by hand" ]
}

@test "without its patch BARb is left alone" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  run "$SCRIPTS/engine-patches.sh" apply "$ENGINE"
  [ "$status" -eq 0 ]
  [[ $output != *"barb.patch"* ]]
  [ "$(cat "$ENGINE/AI/Skirmish/BARb/file.txt")" = "barb" ]
}

@test "a patch that no longer applies fails the check" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  sed -i 's/^+seam$/+other/; s/^ engine$/ changed upstream/' "$ENGINE_PATCHES_DIR/recoil.patch"
  run "$SCRIPTS/engine-patches.sh" check "$ENGINE"
  [ "$status" -ne 0 ]
  [[ $output == *"recoil.patch does not apply"* ]]
}

@test "a checkout that is not at the tag is refused" {
  "$SCRIPTS/engine-patches.sh" export "$ENGINE" seams
  git_quiet -C "$ENGINE" checkout seams
  run "$SCRIPTS/engine-patches.sh" apply "$ENGINE"
  [ "$status" -ne 0 ]
  [[ $output == *"is not at 1.0"* ]]
}

@test "an unknown command is refused with the usage" {
  run "$SCRIPTS/engine-patches.sh" rebase "$ENGINE"
  [ "$status" -ne 0 ]
  [[ $output == *"usage:"* ]]
}
