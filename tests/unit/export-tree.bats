#!/usr/bin/env bats

load helpers

# A fake engine repo tagged 2026.01.01, with one more commit on top.
setup() {
  ENGINE="$BATS_TEST_TMPDIR/engine"
  OUT="$BATS_TEST_TMPDIR/out"
  mkdir -p "$ENGINE/src"
  git -C "$ENGINE" init -q
  echo a >"$ENGINE/src/a.cpp"
  git -C "$ENGINE" add . && git -C "$ENGINE" -c user.name=t -c user.email=t commit -qm one
  git -C "$ENGINE" tag 2026.01.01
  echo b >"$ENGINE/src/b.cpp"
  git -C "$ENGINE" add . && git -C "$ENGINE" -c user.name=t -c user.email=t commit -qm two
}

@test "copies tracked files with their working-tree content" {
  echo edited >"$ENGINE/src/a.cpp"
  run "$SCRIPTS/export-tree.sh" "$ENGINE" "$OUT"
  [ "$status" -eq 0 ]
  [ "$(cat "$OUT/src/a.cpp")" = edited ]
  [ "$(cat "$OUT/src/b.cpp")" = b ]
}

@test "leaves out git metadata and untracked files" {
  touch "$ENGINE/untracked.txt"
  run "$SCRIPTS/export-tree.sh" "$ENGINE" "$OUT"
  [ ! -e "$OUT/.git" ]
  [ ! -e "$OUT/untracked.txt" ]
}

@test "writes the base release tag as VERSION" {
  run "$SCRIPTS/export-tree.sh" "$ENGINE" "$OUT"
  [ "$(cat "$OUT/VERSION")" = 2026.01.01 ]
}

@test "refuses an existing out-dir" {
  mkdir -p "$OUT"
  run "$SCRIPTS/export-tree.sh" "$ENGINE" "$OUT"
  [ "$status" -ne 0 ]
}
