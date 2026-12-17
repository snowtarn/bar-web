#!/usr/bin/env bats
# The docs written here hold Markdown code spans: backticks in single quotes are meant literally.
# shellcheck disable=SC2016

load helpers

# A repository with one script, one make target and one replay command, and a doc with body $1.
doc_repo() {
  REPO="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$REPO/scripts" "$REPO/docs" "$REPO/tools/replay/src"
  git -C "$REPO" init -q
  touch "$REPO/scripts/build.sh"
  printf 'site:\n\ttrue\n' >"$REPO/Makefile"
  echo 'export const COMMANDS = { publish: {} };' >"$REPO/tools/replay/src/commands.ts"
  printf '%s\n' "$1" >"$REPO/docs/guide.md"
}

check_docs() {
  run node "$SCRIPTS/check-doc-paths.ts" "$REPO"
}

@test "passes when every named path, target and command exists" {
  doc_repo 'Run `scripts/build.sh`, `make site` and `replay publish`; see [guide](guide.md).'
  check_docs
  [ "$status" -eq 0 ]
}

@test "names a missing path with its file and line" {
  doc_repo $'Intro\n\nRun `scripts/gone.sh --fast`.'
  check_docs
  [ "$status" -eq 1 ]
  [[ "$output" == *"docs/guide.md:3: scripts/gone.sh"* ]]
}

@test "names a missing link target" {
  doc_repo 'See [the plan](plan.md#steps).'
  check_docs
  [ "$status" -eq 1 ]
  [[ "$output" == *"docs/guide.md:1: plan.md"* ]]
}

@test "names a missing make target and replay command" {
  doc_repo 'Run `make deploy` and `node tools/replay/src/cli.ts mirror`.'
  check_docs
  [ "$status" -eq 1 ]
  [[ "$output" == *"make deploy"* ]]
  [[ "$output" == *"node tools/replay/src/cli.ts mirror"* ]]
}

@test "skips placeholders, addresses and ignored build outputs" {
  doc_repo 'See `scripts/<name>.sh`, [site](https://example.org/x.md) and `scripts/dist/out.js`.'
  echo 'dist/' >"$REPO/.gitignore"
  check_docs
  [ "$status" -eq 0 ]
}

@test "accepts an ignored build folder that is not built yet" {
  doc_repo 'The output is in `scripts/dist` and `scripts/dist/`.'
  echo 'dist/' >"$REPO/.gitignore"
  check_docs
  [ "$status" -eq 0 ]
}

@test "reads commands only in shell blocks" {
  doc_repo $'```\nreplay link ─▶ page\n```\n```sh\nmake deploy\n```'
  check_docs
  [ "$status" -eq 1 ]
  [[ "$output" != *"replay link"* ]]
  [[ "$output" == *"docs/guide.md:5: make deploy"* ]]
}
