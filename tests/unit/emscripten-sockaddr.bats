#!/usr/bin/env bats

# Emscripten's sockaddr reader and writer in a wasm64 build, against the installed (patched)
# toolchain. Runs only where scripts/install-emsdk.sh has installed it.

setup() {
  [[ -f ${BAR_WEB_ROOT:-$HOME/bar-web}/cache/emsdk/${EMSDK_VERSION:-7.0.1}/emsdk_env.sh ]] || skip "no emsdk installed"
}

@test "reads and writes a sockaddr_in at every alignment" {
  run "$BATS_TEST_DIRNAME/../../scripts/test-emscripten-sockaddr.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"ok: sockaddr_in read and written at all four alignments"* ]]
}
