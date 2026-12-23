#!/usr/bin/env bats

load helpers

# A git repository at $1 with one commit of the files given as "path=content" arguments.
commit_files() {
  local repo=$1 entry
  shift
  git init -q "$repo"
  for entry in "$@"; do
    mkdir -p "$(dirname "$repo/${entry%%=*}")"
    echo "${entry#*=}" >"$repo/${entry%%=*}"
  done
  git -C "$repo" add -A
  git -C "$repo" -c user.name=t -c user.email=t@t commit -q -m files
}

# A small checkout with the key's script, the series' upstream file and the live version.
key_checkout() {
  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  commit_files "$CHECKOUT" "engine/versions/2026.09.03/upstream.txt=tag 2026.09.03" \
    "engine/default-version.txt=2026.09.03" \
    "interface/src/definition/version.ts=export const LIVE_VERSION = 17;" \
    "engine/render-interface/a.cpp=a" "README.md=readme"
  mkdir -p "$CHECKOUT/scripts"
  cp "$SCRIPTS/engine-key.sh" "$SCRIPTS/engine-lib.sh" "$CHECKOUT/scripts/"
  echo "# a helper the engine build does not read" >"$CHECKOUT/scripts/lib.sh"
  git -C "$CHECKOUT" add -A
  git -C "$CHECKOUT" -c user.name=t -c user.email=t@t commit -q -m scripts
}

# engine-source.sh from mirror $1 (tag 1.0, the commit check failing after the clone), into
# $BATS_TEST_TMPDIR/engine; a submodule taken from its own address may be a local path.
source_from_mirror() {
  local patches="$BATS_TEST_TMPDIR/patches"
  mkdir -p "$patches"
  printf 'url https://invalid.example/engine.git\ntag 1.0\ncommit %040d\n' 0 >"$patches/upstream.txt"
  ENGINE_PATCHES_DIR=$patches ENGINE_MIRROR=$1 GIT_CONFIG_COUNT=1 \
    GIT_CONFIG_KEY_0=protocol.file.allow GIT_CONFIG_VALUE_0=always \
    run "$SCRIPTS/engine-source.sh" "$BATS_TEST_TMPDIR/engine"
}

# Commits a change of file $1 in the small checkout.
change() {
  echo changed >>"$CHECKOUT/$1"
  git -C "$CHECKOUT" -c user.name=t -c user.email=t@t commit -q -am change
}

@test "the key names the tag, the live version and a hash of the inputs" {
  run "$SCRIPTS/engine-key.sh"
  [ "$status" -eq 0 ]
  [[ $output =~ ^[0-9.]+-i[0-9]+-[0-9a-f]{16}$ ]]
}

@test "the BARb package's key is the engine's with -barb" {
  key_checkout
  [ "$("$CHECKOUT/scripts/engine-key.sh" --barb)" == "$("$CHECKOUT/scripts/engine-key.sh")-barb" ]
}

@test "the key takes no other argument" {
  run "$SCRIPTS/engine-key.sh" --other
  [ "$status" -ne 0 ]
  [[ $output == *"usage"* ]]
}

@test "the key changes with the engine module" {
  key_checkout
  local before
  before=$("$CHECKOUT/scripts/engine-key.sh")
  change engine/render-interface/a.cpp
  [ "$("$CHECKOUT/scripts/engine-key.sh")" != "$before" ]
}

@test "the key stays when a file outside the inputs changes" {
  key_checkout
  local before
  before=$("$CHECKOUT/scripts/engine-key.sh")
  change README.md
  [ "$("$CHECKOUT/scripts/engine-key.sh")" == "$before" ]
}

@test "the key stays when a file of engine/ that no page's build reads changes" {
  key_checkout
  local before file
  for file in recorder/a.cpp recoil/recorder/a.cpp tests/a.cpp wasm/node/a.mjs recoil/surface.txt barb/README.md; do
    mkdir -p "$(dirname "$CHECKOUT/engine/$file")"
    echo a >"$CHECKOUT/engine/$file"
  done
  before=$("$CHECKOUT/scripts/engine-key.sh")
  git -C "$CHECKOUT" add -A
  [ "$("$CHECKOUT/scripts/engine-key.sh")" == "$before" ]
}

@test "no engine source in the key includes the recorder, which is not in it" {
  local sources
  sources=$("$SCRIPTS/engine-key.sh" --list | grep -E '^engine/.*\.(cpp|h)$')
  cd "$SCRIPTS/.."
  # shellcheck disable=SC2086 # one word each
  run grep -nE '#include.*Recorder' $sources
  [ "$status" -eq 1 ]
}

@test "the key changes with the engine build's helpers" {
  key_checkout
  local before
  before=$("$CHECKOUT/scripts/engine-key.sh")
  change scripts/engine-lib.sh
  [ "$("$CHECKOUT/scripts/engine-key.sh")" != "$before" ]
}

@test "the key stays when the other helpers (scripts/lib.sh) change" {
  key_checkout
  local before
  before=$("$CHECKOUT/scripts/engine-key.sh")
  change scripts/lib.sh
  [ "$("$CHECKOUT/scripts/engine-key.sh")" == "$before" ]
}

@test "every script the key's inputs source is an input, and none sources lib.sh" {
  local inputs script sourced
  inputs=$("$SCRIPTS/engine-key.sh" --list)
  while read -r script; do
    ! grep -q '/lib\.sh"' "$SCRIPTS/../$script"
    while read -r sourced; do
      grep -qx "$sourced" <<<"$inputs"
    done < <(sed -n 's#^source .*/\([a-z-]*\.sh\)"$#scripts/\1#p' "$SCRIPTS/../$script")
  done < <(grep '\.sh$' <<<"$inputs")
}

# Adds a second supported version, 2026.11.10, to the small checkout.
second_version() {
  mkdir -p "$CHECKOUT/engine/versions/2026.11.10"
  echo "tag 2026.11.10" >"$CHECKOUT/engine/versions/2026.11.10/upstream.txt"
  git -C "$CHECKOUT" add -A
  git -C "$CHECKOUT" -c user.name=t -c user.email=t@t commit -q -m version
}

@test "the key is of the default version, not the newest, unless ENGINE_VERSION names another" {
  key_checkout
  second_version
  [[ $("$CHECKOUT/scripts/engine-key.sh") == 2026.09.03-* ]]
  [[ $(ENGINE_VERSION=2026.11.10 "$CHECKOUT/scripts/engine-key.sh") == 2026.11.10-* ]]
}

@test "a change of the default version leaves every key alone" {
  key_checkout
  second_version
  local before
  before=$(ENGINE_VERSION=2026.09.03 "$CHECKOUT/scripts/engine-key.sh")
  echo 2026.11.10 >"$CHECKOUT/engine/default-version.txt"
  git -C "$CHECKOUT" -c user.name=t -c user.email=t@t commit -q -am default
  [ "$(ENGINE_VERSION=2026.09.03 "$CHECKOUT/scripts/engine-key.sh")" == "$before" ]
  [[ $("$CHECKOUT/scripts/engine-key.sh") == 2026.11.10-* ]]
}

@test "the default version is listed with --default" {
  key_checkout
  second_version
  cp "$SCRIPTS/engine-versions.sh" "$CHECKOUT/scripts/"
  [ "$("$CHECKOUT/scripts/engine-versions.sh" --default)" == "2026.09.03" ]
}

@test "a version without a series is refused" {
  key_checkout
  ENGINE_VERSION=1999.01.01 run "$CHECKOUT/scripts/engine-key.sh"
  [ "$status" -ne 0 ]
  [[ $output == *"no series"* ]]
}

@test "a change to one version's series leaves the other version's key alone" {
  key_checkout
  second_version
  local before
  before=$(ENGINE_VERSION=2026.09.03 "$CHECKOUT/scripts/engine-key.sh")
  change engine/versions/2026.11.10/upstream.txt
  [ "$(ENGINE_VERSION=2026.09.03 "$CHECKOUT/scripts/engine-key.sh")" == "$before" ]
}

@test "the versions are listed oldest first" {
  key_checkout
  second_version
  mkdir -p "$CHECKOUT/engine/versions/2026.10.2"
  echo "tag 2026.10.2" >"$CHECKOUT/engine/versions/2026.10.2/upstream.txt"
  cp "$SCRIPTS/engine-versions.sh" "$CHECKOUT/scripts/"
  [ "$("$CHECKOUT/scripts/engine-versions.sh" | tr '\n' ' ')" == "2026.09.03 2026.10.2 2026.11.10 " ]
}

@test "the BARb versions are those with a BARb series" {
  key_checkout
  second_version
  mkdir -p "$CHECKOUT/engine/barb/2026.11.10"
  touch "$CHECKOUT/engine/barb/2026.11.10/barb.patch"
  cp "$SCRIPTS/engine-versions.sh" "$CHECKOUT/scripts/"
  [ "$("$CHECKOUT/scripts/engine-versions.sh" --barb)" == "2026.11.10" ]
}

@test "the key names the live version" {
  key_checkout
  run "$CHECKOUT/scripts/engine-key.sh"
  [[ $output == 2026.09.03-i17-* ]]
}

@test "a clone from a mirror takes the submodules from the mirror" {
  local mirror="$BATS_TEST_TMPDIR/mirror"
  commit_files "$BATS_TEST_TMPDIR/sub" "file=from the mirror"
  commit_files "$mirror" "README=engine"
  git -C "$mirror" -c protocol.file.allow=always submodule --quiet add "$BATS_TEST_TMPDIR/sub" lib/sub
  git -C "$mirror" -c user.name=t -c user.email=t@t commit -q -m submodule
  git -C "$mirror" tag 1.0
  rm -rf "$BATS_TEST_TMPDIR/sub" # only the mirror's own checkout of it is left
  export ENGINE_PATCHES_DIR="$BATS_TEST_TMPDIR/patches" ENGINE_MIRROR=$mirror
  mkdir -p "$ENGINE_PATCHES_DIR"
  printf 'url https://invalid.example/engine.git\ntag 1.0\ncommit %040d\n' 0 \
    >"$ENGINE_PATCHES_DIR/upstream.txt"
  run "$SCRIPTS/engine-source.sh" "$BATS_TEST_TMPDIR/engine"
  [[ $output == *"tag 1.0 is not"* ]] # the commit check comes after the clone
  [ "$(cat "$BATS_TEST_TMPDIR/engine/lib/sub/file")" == "from the mirror" ]
}

@test "a submodule the mirror has no checkout of comes from its own address" {
  local mirror="$BATS_TEST_TMPDIR/mirror"
  commit_files "$BATS_TEST_TMPDIR/new" "file=from its address"
  commit_files "$mirror" "README=engine"
  git -C "$mirror" -c protocol.file.allow=always submodule --quiet add "$BATS_TEST_TMPDIR/new" lib/new
  git -C "$mirror" -c user.name=t -c user.email=t@t commit -q -m submodule
  git -C "$mirror" tag 1.0
  git -C "$mirror" submodule --quiet deinit -f lib/new # a newer tag's submodule, not checked out
  rm -rf "$mirror/.git/modules/lib/new"
  source_from_mirror "$mirror"
  [ "$(cat "$BATS_TEST_TMPDIR/engine/lib/new/file")" == "from its address" ]
}

@test "a submodule whose mirror checkout lacks the pinned commit comes from its own address" {
  local mirror="$BATS_TEST_TMPDIR/mirror"
  commit_files "$BATS_TEST_TMPDIR/sub" "file=old"
  commit_files "$mirror" "README=engine"
  git -C "$mirror" -c protocol.file.allow=always submodule --quiet add "$BATS_TEST_TMPDIR/sub" lib/sub
  echo new >"$BATS_TEST_TMPDIR/sub/file"
  git -C "$BATS_TEST_TMPDIR/sub" -c user.name=t -c user.email=t@t commit -q -am newer
  # The tag pins the newer commit, which the mirror's checkout never fetched.
  git -C "$mirror" update-index --cacheinfo "160000,$(git -C "$BATS_TEST_TMPDIR/sub" rev-parse HEAD),lib/sub"
  git -C "$mirror" -c user.name=t -c user.email=t@t commit -q -m "submodule, newer"
  git -C "$mirror" tag 1.0
  source_from_mirror "$mirror"
  [ "$(cat "$BATS_TEST_TMPDIR/engine/lib/sub/file")" == "new" ]
}

@test "the site's engine build needs a work and an out folder" {
  run "$SCRIPTS/build-site-engine.sh" --work "$BATS_TEST_TMPDIR/work"
  [ "$status" -ne 0 ]
  [[ $output == *"usage"* ]]
}

# A small checkout with build-site-engine.sh and stand-ins for the steps it runs: the source,
# the builds (each records its module and cache base, and writes a wasm holding $WASM_TEXT) and
# the package; llvm-strip copies.
site_build_checkout() {
  CHECKOUT="$BATS_TEST_TMPDIR/checkout"
  commit_files "$CHECKOUT" "engine/versions/2026.09.03/upstream.txt=tag 2026.09.03" \
    "engine/default-version.txt=2026.09.03" "engine/render-interface/a.cpp=a"
  echo untracked >"$CHECKOUT/engine/render-interface/b.cpp"
  mkdir -p "$CHECKOUT/scripts"
  cp "$SCRIPTS/build-site-engine.sh" "$SCRIPTS/engine-lib.sh" "$CHECKOUT/scripts/"
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$CHECKOUT/scripts/engine-source.sh" <<<'mkdir -p "$1"'
  make_executable "$CHECKOUT/scripts/build-wasm.sh" <<'STUB'
echo "module=$WASM_MODULE_DIR" >>"$CALLS"
mkdir -p "$WASM_BUILD_DIR"
echo "${WASM_TEXT:-}" >"$WASM_BUILD_DIR/spring-headless.wasm"
STUB
  make_executable "$CHECKOUT/scripts/package-engine.sh" <<<'echo package'
  use_temp_root
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$BAR_WEB_ROOT/cache/emsdk/7.0.1/upstream/bin/llvm-strip" <<<'cp "$4" "$3"'
  export CALLS="$BATS_TEST_TMPDIR/calls" WORK="$BATS_TEST_TMPDIR/work"
}

@test "the site's engine builds take the module's tracked files from the work folder" {
  site_build_checkout
  run "$CHECKOUT/scripts/build-site-engine.sh" --work "$WORK" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -eq 0 ]
  local version=$WORK/2026.09.03
  [ "$(sort -u "$CALLS")" == "module=$version/module" ]
  [ "$(cat "$version/module/render-interface/a.cpp")" == a ]
  [ ! -e "$version/module/render-interface/b.cpp" ]
}

@test "a build that names the checkout is refused" {
  site_build_checkout
  WASM_TEXT="assert in $CHECKOUT/engine/a.cpp" \
    run "$CHECKOUT/scripts/build-site-engine.sh" --work "$WORK" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [[ $output == *"names a folder of this machine"* ]]
}

@test "a build that names the workspace is refused" {
  site_build_checkout
  WASM_TEXT="a header in $BAR_WEB_ROOT/cache/emsdk/x.h" \
    run "$CHECKOUT/scripts/build-site-engine.sh" --work "$WORK" --out "$BATS_TEST_TMPDIR/out"
  [ "$status" -ne 0 ]
  [[ $output == *"names a folder of this machine"* ]]
}
