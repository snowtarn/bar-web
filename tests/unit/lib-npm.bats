#!/usr/bin/env bats

load helpers

setup() {
  # shellcheck source=../../scripts/lib.sh
  source "$SCRIPTS/lib.sh"
  PACKAGE="$BATS_TEST_TMPDIR/pkg"
  mkdir -p "$PACKAGE"
  touch "$PACKAGE/package-lock.json"
  # A stub npm that records each call and "installs" like npm ci does.
  export NPM_CALLS="$BATS_TEST_TMPDIR/npm-calls"
  make_executable "$BATS_TEST_TMPDIR/bin/npm" <<'EOF2'
echo "$*" >>"$NPM_CALLS"
mkdir -p "$2/node_modules"
touch "$2/node_modules/.package-lock.json"
EOF2
  PATH="$BATS_TEST_TMPDIR/bin:$PATH"
}

@test "installs when node_modules is missing" {
  ensure_npm_packages "$PACKAGE"
  [ "$(wc -l <"$NPM_CALLS")" -eq 1 ]
}

@test "does not install again when node_modules is current" {
  ensure_npm_packages "$PACKAGE"
  ensure_npm_packages "$PACKAGE"
  [ "$(wc -l <"$NPM_CALLS")" -eq 1 ]
}

@test "installs again when the lock file is newer" {
  ensure_npm_packages "$PACKAGE"
  touch -d "1 minute" "$PACKAGE/package-lock.json"
  ensure_npm_packages "$PACKAGE"
  [ "$(wc -l <"$NPM_CALLS")" -eq 2 ]
}
