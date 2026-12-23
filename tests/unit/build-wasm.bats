#!/usr/bin/env bats

load helpers

# A fake emsdk, deps prefix and patched engine tree; cmake and ninja record
# their arguments (ninja also its build slot).
setup() {
  use_temp_root
  export CALLS="$BATS_TEST_TMPDIR/calls" EMSDK_VERSION=1.2.3
  export RECOIL_DIR="$BATS_TEST_TMPDIR/recoil"
  local bin="$BATS_TEST_TMPDIR/bin"
  mkdir -p "$BAR_WEB_ROOT/cache/emsdk/1.2.3" "$RECOIL_DIR"
  TOOLCHAIN="$RECOIL_DIR/rts/build/cmake/Wasm/Toolchain.cmake"
  mkdir -p "$(dirname "$TOOLCHAIN")"
  touch "$RECOIL_DIR/CMakeLists.txt" "$TOOLCHAIN"
  echo "export PATH=\"$bin:\$PATH\"" >"$BAR_WEB_ROOT/cache/emsdk/1.2.3/emsdk_env.sh"
  DEPS="$BAR_WEB_ROOT/cache/wasm-deps/1.2.3/wasm32"
  DEPS64="$BAR_WEB_ROOT/cache/wasm-deps/1.2.3/wasm64"
  mkdir -p "$DEPS/lib" "$DEPS64/lib"
  touch "$DEPS/lib/libIL.a" "$DEPS64/lib/libIL.a"
  make_executable "$bin/cmake" <<<"echo \"cmake \$*\" >>\"\$CALLS\""
  make_executable "$bin/ninja" <<<"echo \"ninja \$* slot=\$BUILD_SLOT\" >>\"\$CALLS\""
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$bin/ccache-env" <<<'echo "dir=$CCACHE_DIR max=$CCACHE_MAXSIZE"'
}

@test "configures with the engine's toolchain file and the deps prefix" {
  run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q "^cmake -S $RECOIL_DIR -B $RECOIL_DIR/build-wasm32 " "$CALLS"
  grep -q -- "-DCMAKE_TOOLCHAIN_FILE=$TOOLCHAIN " "$CALLS"
  grep -q -- "-DRECOIL_WASM_DEPS=$DEPS " "$CALLS"
}

@test "links our module into the engine" {
  run "$SCRIPTS/build-wasm.sh"
  grep -q -- "-DRECOIL_EXTRA_MODULES=$(cd "$SCRIPTS/../engine" && pwd) " "$CALLS"
}

@test "compiles without debug information and keeps the functions' names" {
  run "$SCRIPTS/build-wasm.sh"
  grep -q -- "-DCMAKE_CXX_FLAGS_RELWITHDEBINFO=-O3 -DNDEBUG " "$CALLS"
  grep -q -- "-DCMAKE_EXE_LINKER_FLAGS=--profiling-funcs " "$CALLS"
}

@test "passes extra cmake flags last" {
  run "$SCRIPTS/build-wasm.sh" -DFOO=ON
  grep -q -- "-DAI_TYPES=NONE -DFOO=ON$" "$CALLS"
}

@test "refuses an engine tree without the patch series" {
  rm "$TOOLCHAIN"
  run "$SCRIPTS/build-wasm.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"apply the patch series"* ]]
  [ ! -e "$CALLS" ]
}

@test "builds engine-headless in a build slot" {
  NINJA_FLAGS="-k 0" run "$SCRIPTS/build-wasm.sh"
  grep -qx "ninja -C $RECOIL_DIR/build-wasm32 -k 0 engine-headless slot=1" "$CALLS"
}

@test "builds wasm32 by default" {
  run "$SCRIPTS/build-wasm.sh"
  grep -q -- "-DRECOIL_WASM_ARCH=wasm32 " "$CALLS"
}

@test "WASM_ARCH=wasm64 switches the arch, build dir and deps" {
  WASM_ARCH=wasm64 run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q "^cmake -S $RECOIL_DIR -B $RECOIL_DIR/build-wasm64 " "$CALLS"
  grep -q -- "-DRECOIL_WASM_ARCH=wasm64 " "$CALLS"
  grep -q -- "-DRECOIL_WASM_DEPS=$DEPS64 " "$CALLS"
}

@test "builds for node by default" {
  run "$SCRIPTS/build-wasm.sh"
  grep -q -- "-DRECOIL_WASM_ENV=node " "$CALLS"
}

@test "WASM_ENV=web switches the environment and the build dir" {
  WASM_ARCH=wasm64 WASM_ENV=web run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q "^cmake -S $RECOIL_DIR -B $RECOIL_DIR/build-wasm64-web " "$CALLS"
  grep -q -- "-DRECOIL_WASM_ENV=web " "$CALLS"
}

@test "rejects an unknown WASM_ENV" {
  WASM_ENV=deno run "$SCRIPTS/build-wasm.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"WASM_ENV must be node or web"* ]]
  [ ! -e "$CALLS" ]
}

@test "rejects an unknown WASM_ARCH" {
  WASM_ARCH=wasm16 run "$SCRIPTS/build-wasm.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"WASM_ARCH must be wasm32 or wasm64"* ]]
  [ ! -e "$CALLS" ]
}

@test "fails clearly without the wasm deps" {
  rm "$DEPS/lib/libIL.a"
  run "$SCRIPTS/build-wasm.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"run scripts/build-wasm-deps.sh"* ]]
}

@test "builds without link-time optimization by default, said explicitly" {
  run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q -- "-DRECOIL_WASM_LTO=OFF " "$CALLS"
}

@test "WASM_LTO=1 turns link-time optimization on" {
  WASM_LTO=1 run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q -- "-DRECOIL_WASM_LTO=ON " "$CALLS"
}

@test "rejects an unknown WASM_LTO" {
  WASM_LTO=yes run "$SCRIPTS/build-wasm.sh"
  [ "$status" -ne 0 ]
  [[ $output == *"WASM_LTO must be 0 or 1"* ]]
  [ ! -f "$CALLS" ]
}

@test "the compiler cache is the root's, up to 15 GiB" {
  # shellcheck disable=SC2016 # expanded by the stand-in
  make_executable "$BATS_TEST_TMPDIR/bin/ninja" <<<'ccache-env >>"$CALLS"'
  run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -qx "dir=$BAR_WEB_ROOT/cache/ccache/wasm max=15G" "$CALLS"
}

@test "the compiler sees the machine's folders renamed" {
  WASM_BUILD_DIR="$BATS_TEST_TMPDIR/build" run "$SCRIPTS/build-wasm.sh"
  [ "$status" -eq 0 ]
  grep -q -- "-ffile-prefix-map=$BATS_TEST_TMPDIR/build=/build " "$CALLS"
  grep -q -- "-ffile-prefix-map=$RECOIL_DIR=/recoil " "$CALLS"
  grep -q -- "-ffile-prefix-map=$BAR_WEB_ROOT/cache/emsdk/1.2.3=/emsdk" "$CALLS"
}
