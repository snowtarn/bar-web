#!/usr/bin/env bats

load helpers

# The unit tests do not depend on the caller's shell: a WASM_BUILD_DIR exported for the engine
# viewer must not change a result.
@test "a test file passes with WASM_BUILD_DIR set" {
  WASM_BUILD_DIR=/nonexistent run env -u BATS_TEST_TMPDIR -u BATS_RUN_TMPDIR -u BATS_TMPDIR \
    bats "$BATS_TEST_DIRNAME/build-wasm.bats"
  [ "$status" -eq 0 ]
}

@test "the helpers unset the overrides the scripts read" {
  [ -z "${WASM_BUILD_DIR:-}" ]
}
