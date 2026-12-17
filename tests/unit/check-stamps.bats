#!/usr/bin/env bats

load helpers

setup() {
  use_temp_root
  # shellcheck source=../../scripts/lib.sh
  source "$SCRIPTS/lib.sh"
  # shellcheck source=../../scripts/stamps.sh
  source "$SCRIPTS/stamps.sh"
  export CHECK_STAMP_DIR="$BATS_TEST_TMPDIR/stamps"
  REPO="$BATS_TEST_TMPDIR/repo"
  git init -q "$REPO"
  mkdir -p "$REPO/src" "$REPO/docs"
  echo one >"$REPO/src/a.txt"
  echo notes >"$REPO/docs/n.txt"
  git -C "$REPO" add -A
  git -C "$REPO" -c user.name=t -c user.email=t@t commit -q -m first
}

key() {
  stamp_key "$REPO" "${EXTRA:-}" src
}

@test "the key is the same for the same content" {
  [ "$(key)" = "$(key)" ]
}

@test "the key follows a change to a file under the path, committed or not" {
  before=$(key)
  echo two >"$REPO/src/a.txt"
  [ "$(key)" != "$before" ]
}

@test "the key follows a new file, and a deleted one" {
  before=$(key)
  echo x >"$REPO/src/b.txt"
  with_new=$(key)
  [ "$with_new" != "$before" ]
  rm "$REPO/src/b.txt"
  [ "$(key)" = "$before" ]
  rm "$REPO/src/a.txt"
  [ "$(key)" != "$before" ]
}

@test "the key ignores other paths and ignored files" {
  before=$(key)
  echo changed >"$REPO/docs/n.txt"
  echo '*.log' >"$REPO/.gitignore"
  echo noise >"$REPO/src/x.log"
  [ "$(key)" = "$before" ]
}

@test "a path left out with an exclusion does not change the key" {
  before=$(stamp_key "$REPO" "" . ':!docs' ':!*.md')
  echo changed >"$REPO/docs/n.txt"
  echo notes >"$REPO/src/readme.md"
  [ "$(stamp_key "$REPO" "" . ':!docs' ':!*.md')" = "$before" ]
  echo two >"$REPO/src/a.txt"
  [ "$(stamp_key "$REPO" "" . ':!docs' ':!*.md')" != "$before" ]
}

@test "the key follows the extra text" {
  [ "$(EXTRA=a key)" != "$(EXTRA=b key)" ]
}

@test "the key leaves the repository's index alone" {
  echo new >"$REPO/src/b.txt"
  key >/dev/null
  [ -z "$(git -C "$REPO" diff --cached --name-only)" ]
}

@test "a key for a path that is not there fails" {
  run stamp_key "$REPO" "" nowhere
  [ "$status" -ne 0 ]
}

@test "a recorded pass is found by its step and key, and says where" {
  stamp_record viewer abc "$REPO"
  run stamp_passed viewer abc
  [ "$status" -eq 0 ]
  [[ "$output" == *"in repo" ]]
  run stamp_passed viewer other
  [ "$status" -ne 0 ]
  run stamp_passed other abc
  [ "$status" -ne 0 ]
}

@test "CHECK_FORCE=1 finds no pass" {
  stamp_record viewer abc "$REPO"
  CHECK_FORCE=1 run stamp_passed viewer abc
  [ "$status" -ne 0 ]
}

@test "a step named by a path has its stamp" {
  stamp_record "node renderer/ts/scene" abc "$REPO"
  run stamp_passed "node renderer/ts/scene" abc
  [ "$status" -eq 0 ]
}

@test "stamps older than 30 days are dropped when one is recorded" {
  stamp_record viewer old "$REPO"
  touch -d '31 days ago' "$CHECK_STAMP_DIR/viewer-old"
  stamp_record viewer new "$REPO"
  [ ! -e "$CHECK_STAMP_DIR/viewer-old" ]
  [ -e "$CHECK_STAMP_DIR/viewer-new" ]
}

# git compares file times to the second, and rehashes an entry only when it is not older than
# the index file ("racily clean"): the private copy of the index must keep the original's time.
@test "the key follows a change of the same size in the second the file was indexed" {
  second=$(date -d '1 minute ago' +%s)
  touch -d "@$second" "$REPO/src/a.txt"
  git -C "$REPO" update-index --refresh -q
  touch -d "@$second" "$REPO/.git/index"
  before=$(key)
  echo two >"$REPO/src/a.txt"
  touch -d "@$second" "$REPO/src/a.txt"
  [ "$(key)" != "$before" ]
}
