#!/usr/bin/env bats

load helpers

# A wasm build folder: spring-headless.js and .wasm, base/, and a VERSION file beside it.
recorder_build() {
  BUILD="$BATS_TEST_TMPDIR/build"
  mkdir -p "$BUILD/base"
  echo js >"$BUILD/spring-headless.js"
  echo wasm >"$BUILD/spring-headless.wasm"
  echo content >"$BUILD/base/springcontent.sdz"
  echo 2026.09.03 >"$BATS_TEST_TMPDIR/VERSION"
}

pack() {
  "$SCRIPTS/pack-recorder.sh" "$BUILD" "$BATS_TEST_TMPDIR/VERSION" "$BATS_TEST_TMPDIR/$1"
}

@test "the key names the upstream tag and a hash of the inputs" {
  run "$SCRIPTS/recorder-key.sh"
  [ "$status" -eq 0 ]
  [[ $output =~ ^$(sed -n 's/^tag //p' "$SCRIPTS/../engine/versions/2026.09.03/upstream.txt")-[0-9a-f]{16}$ ]]
}

@test "the key is the same for the same checkout" {
  [ "$("$SCRIPTS/recorder-key.sh")" == "$("$SCRIPTS/recorder-key.sh")" ]
}

@test "a recorder packs as VERSION and build/, the same bytes each time" {
  recorder_build
  pack a.tar.zst
  pack b.tar.zst
  run tar --zstd -tf "$BATS_TEST_TMPDIR/a.tar.zst"
  [[ $output == *"VERSION"* ]]
  [[ $output == *"build/spring-headless.wasm"* ]]
  [[ $output == *"build/base/springcontent.sdz"* ]]
  cmp "$BATS_TEST_TMPDIR/a.tar.zst" "$BATS_TEST_TMPDIR/b.tar.zst"
}

@test "the packed build carries the engine's version for the replay tool" {
  recorder_build
  pack a.tar.zst
  [ "$(tar --zstd -xOf "$BATS_TEST_TMPDIR/a.tar.zst" build/VERSION)" == 2026.09.03 ]
}

@test "packing refuses a build without the engine's wasm" {
  recorder_build
  rm "$BUILD/spring-headless.wasm"
  run pack a.tar.zst
  [ "$status" -ne 0 ]
  [[ $output == *"no spring-headless.wasm"* ]]
}

@test "the engine source refuses a tag that is not the named commit" {
  local upstream="$BATS_TEST_TMPDIR/upstream"
  git init -q "$upstream"
  git -C "$upstream" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
  git -C "$upstream" tag 1.0
  export ENGINE_PATCHES_DIR="$BATS_TEST_TMPDIR/patches"
  mkdir -p "$ENGINE_PATCHES_DIR"
  printf 'url file://%s\ntag 1.0\ncommit %040d\n' "$upstream" 0 >"$ENGINE_PATCHES_DIR/upstream.txt"
  run "$SCRIPTS/engine-source.sh" "$BATS_TEST_TMPDIR/engine"
  [ "$status" -ne 0 ]
  [[ $output == *"tag 1.0 is not"* ]]
}
