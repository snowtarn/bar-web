#!/usr/bin/env bats

load helpers

# Builds the wasm static-library table natively with a driver that stubs the
# AI functions, and asks it for (library path, symbol) pairs. The table is a
# new file of the engine patch series, taken from the patch.
setup() {
  local src="$BATS_TEST_TMPDIR/rts/System/Platform/Wasm"
  (cd "$BATS_TEST_TMPDIR" && git apply --include='rts/System/Platform/Wasm/*StaticLibraries*' \
    "$SCRIPTS/../engine/versions/2026.09.03/recoil.patch")
  LOOKUP="$BATS_TEST_TMPDIR/lookup"
  cc -std=c11 -Wall -Werror -I"$src" -o "$LOOKUP" \
    "$src/StaticLibraries.c" "$FIXTURES/static-ai/lookup.c"
}

lookup() {
  run "$LOOKUP" "$@"
  [ "$status" -eq 0 ]
}

@test "finds the C interface by its native library path" {
  lookup /data/AI/Interfaces/C/0.1/libAIInterface.so initStatic
  [ "$output" = "initStatic" ]
}

@test "finds NullAI's handleEvent" {
  lookup /data/AI/Skirmish/NullAI/0.1/libSkirmishAI.so handleEvent
  [ "$output" = "handleEvent" ]
}

@test "accepts a doubled separator before the file name" {
  lookup /data/AI/Skirmish/NullAI/0.1//libSkirmishAI.so handleEvent
  [ "$output" = "handleEvent" ]
}

@test "an export the library does not have is not found" {
  lookup /data/AI/Skirmish/NullAI/0.1/libSkirmishAI.so init
  [ "$output" = "none" ]
}

@test "an AI that is not linked in is not found" {
  lookup /data/AI/Skirmish/BARb/stable/libSkirmishAI.so handleEvent
  [ "$output" = "no library" ]
}

@test "the library file name must match too" {
  lookup /data/AI/Interfaces/C/0.1/libSkirmishAI.so initStatic
  [ "$output" = "no library" ]
}
