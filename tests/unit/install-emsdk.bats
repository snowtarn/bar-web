#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

load helpers

# A fake git whose clone creates a fake emsdk checkout: `emsdk` records its
# arguments, emsdk_env.sh puts fake emcc, clang and node on the PATH.
setup() {
  use_temp_root
  FAKE_BIN="$BATS_TEST_TMPDIR/bin"
  export CALLS="$BATS_TEST_TMPDIR/calls"
  make_executable "$FAKE_BIN/git" <<'EOF'
echo "git $*" >>"$CALLS"
dir=${*: -1}
mkdir -p "$dir/.git" "$dir/upstream/bin" "$dir/upstream/emscripten" "$dir/node/bin"
echo old >"$dir/upstream/emscripten/file.txt"
printf '#!/usr/bin/env bash\necho "emsdk $*" >>"%s"\n' "$CALLS" >"$dir/emsdk"
printf '#!/usr/bin/env bash\necho "clang version 99"\n' >"$dir/upstream/bin/clang"
printf '#!/usr/bin/env bash\necho "emcc 9.9.9"\n' >"$dir/upstream/bin/emcc"
printf '#!/usr/bin/env bash\necho v99.0.0\n' >"$dir/node/bin/node"
chmod +x "$dir/emsdk" "$dir/upstream/bin/"*
chmod +x "$dir/node/bin/node"
cat >"$dir/emsdk_env.sh" <<ENV
export EMSDK="$dir" EMSDK_NODE="$dir/node/bin/node" PATH="$dir/upstream/bin:\$PATH"
ENV
EOF
  export PATH="$FAKE_BIN:$PATH"
  export EMSDK_VERSION=1.2.3
  export EMSCRIPTEN_PATCHES_DIR="$BATS_TEST_TMPDIR/patches"
  mkdir -p "$EMSCRIPTEN_PATCHES_DIR"
  INSTALL="$BAR_WEB_ROOT/cache/emsdk/1.2.3"
}

@test "clones emsdk at the pinned tag into the cache" {
  run "$SCRIPTS/install-emsdk.sh"
  [ "$status" -eq 0 ]
  grep -qx "git clone --quiet --depth 1 --branch 1.2.3 https://github.com/emscripten-core/emsdk.git $INSTALL" "$CALLS"
}

@test "installs and activates the pinned release" {
  run "$SCRIPTS/install-emsdk.sh"
  grep -qx "emsdk install 1.2.3" "$CALLS"
  grep -qx "emsdk activate 1.2.3" "$CALLS"
}

@test "reuses an existing checkout" {
  "$SCRIPTS/install-emsdk.sh"
  : >"$CALLS"
  run "$SCRIPTS/install-emsdk.sh"
  [ "$status" -eq 0 ]
  run ! grep -q '^git ' "$CALLS"
}

@test "prints the versions of emcc, clang and node" {
  run "$SCRIPTS/install-emsdk.sh"
  [[ "$output" == *"emsdk: 1.2.3"* ]]
  [[ "$output" == *"emcc: emcc 9.9.9"* ]]
  [[ "$output" == *"clang: clang version 99"* ]]
  [[ "$output" == *"node: $INSTALL/node/bin/node v99.0.0"* ]]
}

# A patch of the fake Emscripten's file.txt, from "old" to "new".
add_patch() {
  printf -- '--- a/file.txt\n+++ b/file.txt\n@@ -1 +1 @@\n-old\n+new\n' >"$EMSCRIPTEN_PATCHES_DIR/change.patch"
}

@test "patches Emscripten's sources with each patch of the directory" {
  add_patch
  run "$SCRIPTS/install-emsdk.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$INSTALL/upstream/emscripten/file.txt")" = new ]
}

@test "applies a patch once: a rerun finds it applied" {
  add_patch
  "$SCRIPTS/install-emsdk.sh"
  run "$SCRIPTS/install-emsdk.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"already patched: change.patch"* ]]
  [ "$(cat "$INSTALL/upstream/emscripten/file.txt")" = new ]
}

@test "fails when a patch no longer applies" {
  add_patch
  "$SCRIPTS/install-emsdk.sh"
  echo other >"$INSTALL/upstream/emscripten/file.txt"
  run "$SCRIPTS/install-emsdk.sh"
  [ "$status" -ne 0 ]
}
