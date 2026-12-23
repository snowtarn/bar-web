#!/usr/bin/env bats

load helpers

# A series folder of its own, its upstream a local repository tagged 1.0.
setup() {
  UPSTREAM="$BATS_TEST_TMPDIR/upstream"
  git init -q "$UPSTREAM"
  git -C "$UPSTREAM" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
  git -C "$UPSTREAM" tag 1.0
  export ENGINE_PATCHES_DIR="$BATS_TEST_TMPDIR/patches"
  mkdir -p "$ENGINE_PATCHES_DIR"
  echo patch >"$ENGINE_PATCHES_DIR/pr-downloader.patch"
  echo patch >"$ENGINE_PATCHES_DIR/recoil.patch"
  upstream_at "$(git -C "$UPSTREAM" rev-parse HEAD)"
}

upstream_at() {
  printf 'url file://%s\ntag 1.0\ncommit %s\n' "$UPSTREAM" "$1" >"$ENGINE_PATCHES_DIR/upstream.txt"
}

key() {
  "$SCRIPTS/pr-downloader-key.sh"
}

@test "the key names the upstream tag and a hash of the inputs" {
  [[ $(key) =~ ^1\.0-[0-9a-f]{16}$ ]]
}

@test "the key changes with pr-downloader's patch" {
  local before
  before=$(key)
  echo changed >"$ENGINE_PATCHES_DIR/pr-downloader.patch"
  [ "$(key)" != "$before" ]
}

@test "the key stays when only the engine's patch changes" {
  local before
  before=$(key)
  echo changed >"$ENGINE_PATCHES_DIR/recoil.patch"
  [ "$(key)" == "$before" ]
}

@test "a release refuses a tag that is not the named commit" {
  upstream_at "$(printf '%040d' 0)"
  run "$SCRIPTS/release-pr-downloader.sh" "$BATS_TEST_TMPDIR/work" "$BATS_TEST_TMPDIR/out.tar.zst"
  [ "$status" -ne 0 ]
  [[ $output == *"the tag is not"* ]]
}
