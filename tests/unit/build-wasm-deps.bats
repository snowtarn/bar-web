#!/usr/bin/env bats

bats_require_minimum_version 1.5.0

load helpers

# A fake emsdk whose tools record their calls, and a fake curl that serves
# files from $SERVED.
setup() {
  use_temp_root
  export CALLS="$BATS_TEST_TMPDIR/calls" SERVED="$BATS_TEST_TMPDIR/served"
  export EMSDK_VERSION=1.2.3
  local emsdk="$BAR_WEB_ROOT/cache/emsdk/1.2.3" bin="$BATS_TEST_TMPDIR/bin"
  mkdir -p "$emsdk" "$SERVED"
  echo "export PATH=\"$bin:\$PATH\"" >"$emsdk/emsdk_env.sh"
  for tool in embuilder emcmake ninja; do
    make_executable "$bin/$tool" <<<"echo \"$tool \$*\" >>\"\$CALLS\""
  done
  make_executable "$bin/curl" <<'EOF'
out=$3 url=$4
cp "$SERVED/$(basename "$url")" "$out"
EOF
}

@test "fails clearly when the pinned emsdk is not installed" {
  export EMSDK_VERSION=9.9.9
  run "$SCRIPTS/build-wasm-deps.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"no emsdk 9.9.9"* ]]
}

@test "builds the Emscripten ports first" {
  echo "not the real DevIL" >"$SERVED/v1.8.0.tar.gz"
  run "$SCRIPTS/build-wasm-deps.sh"
  grep -qx "embuilder build zlib freetype-legacysjlj libpng-mt-legacysjlj libjpeg sdl2" "$CALLS"
}

@test "builds the wasm64 ports with --wasm64" {
  echo "not the real DevIL" >"$SERVED/v1.8.0.tar.gz"
  run "$SCRIPTS/build-wasm-deps.sh"
  grep -qx "embuilder --wasm64 build zlib freetype-legacysjlj libpng-mt-legacysjlj libjpeg sdl2" "$CALLS"
}

@test "WASM_ARCHS limits the architectures" {
  echo "not the real DevIL" >"$SERVED/v1.8.0.tar.gz"
  WASM_ARCHS=wasm64 run "$SCRIPTS/build-wasm-deps.sh"
  [ "$(grep -c '^embuilder ' "$CALLS")" -eq 1 ]
  grep -q "^embuilder --wasm64 build " "$CALLS"
}

@test "rejects an unknown architecture before building anything" {
  WASM_ARCHS=wasm16 run "$SCRIPTS/build-wasm-deps.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"unknown wasm architecture 'wasm16'"* ]]
  [ ! -e "$CALLS" ]
}

@test "refuses a download whose checksum does not match the pin" {
  echo "not the real DevIL" >"$SERVED/v1.8.0.tar.gz"
  run "$SCRIPTS/build-wasm-deps.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"checksum mismatch"* ]]
  run ! grep -q '^emcmake ' "$CALLS"
}
