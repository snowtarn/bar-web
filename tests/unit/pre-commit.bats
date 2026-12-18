#!/usr/bin/env bats

load helpers

# Each test stages files in a new repository with the project's biome.json and runs the hook.
setup() {
  REPO_DIR="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$REPO_DIR"
  cd "$REPO_DIR" || return 1
  git init -q .
  cp "$SCRIPTS/../biome.json" .
  export BIOME="$SCRIPTS/../pages/node_modules/.bin/biome"
}

# Writes file $1 with stdin and stages it.
staged_file() {
  mkdir -p "$(dirname "$1")"
  cat >"$1"
  git add "$1"
}

hook() {
  run "$SCRIPTS/hooks/pre-commit"
}

@test "nothing staged passes" {
  hook
  [ "$status" -eq 0 ]
}

@test "a tidy module passes" {
  [ -x "$BIOME" ] || skip "no biome in pages"
  printf 'import { a } from "./a.mjs";\nimport { b } from "./b.mjs";\n\nexport const c = a + b;\n' |
    staged_file src/c.mjs
  hook
  [ "$status" -eq 0 ]
}

@test "unsorted imports refuse the commit" {
  [ -x "$BIOME" ] || skip "no biome in pages"
  printf 'import { b } from "./b.mjs";\nimport { a } from "./a.mjs";\n\nexport const c = a + b;\n' |
    staged_file src/c.mjs
  hook
  [ "$status" -eq 1 ]
  [[ $output == *"commit refused, biome found errors"* ]]
}

@test "an unformatted module refuses the commit" {
  [ -x "$BIOME" ] || skip "no biome in pages"
  printf 'export const c = {a:1};\n' | staged_file src/c.mjs
  hook
  [ "$status" -eq 1 ]
}

@test "a module that is not staged is not checked" {
  [ -x "$BIOME" ] || skip "no biome in pages"
  printf 'export const c = {a:1};\n' >c.mjs
  hook
  [ "$status" -eq 0 ]
}

@test "a shell error refuses the commit" {
  # shellcheck disable=SC2016 # the unquoted $1 is the error the hook must find
  printf '#!/usr/bin/env bash\necho $1\n' | staged_file run.sh
  hook
  [ "$status" -eq 1 ]
  [[ $output == *"commit refused, shell found errors"* ]]
}

@test "without biome, modules are left out with a note" {
  export BIOME=
  printf 'export const c = {a:1};\n' | staged_file src/c.mjs
  hook
  [ "$status" -eq 0 ]
  [[ $output == *"biome left out"* ]]
}
