#!/usr/bin/env bats

load helpers

# Builds AngelScript (BARb's copy, from the pinned engine checkout) natively with
# AS_MAX_PORTABILITY, as Emscripten forces it, and a driver
# (fixtures/barb-generic/generic-driver.cpp) that registers functions through
# BARb's ScriptGeneric.h, taken from engine/barb/2026.09.03/barb.patch. Each test runs
# a script and checks what it printed.
setup_file() {
  local barb=${BARB_DIR:-$HOME/bar-web/repos/recoil/AI/Skirmish/BARb}
  [[ -d $barb/src/lib/angelscript ]] || return 0
  export BARB_TEST_DIR="$BATS_FILE_TMPDIR/barb"
  mkdir -p "$BARB_TEST_DIR/src/circuit"
  (cd "$BARB_TEST_DIR" && git apply --include='src/circuit/script/ScriptGeneric.h' \
    "$SCRIPTS/../engine/barb/2026.09.03/barb.patch")
  export INCLUDES="-I$barb/src/lib -I$barb/src/lib/angelscript/include -I$BARB_TEST_DIR/src/circuit"
  build_driver "$barb/src/lib"
}

build_driver() {
  local lib=$1 objects="$BATS_FILE_TMPDIR/objects"
  mkdir -p "$objects"
  # shellcheck disable=SC2016
  printf '%s\n' "$lib"/angelscript/source/*.cpp "$lib/angelscript/add_on/scriptstdstring/scriptstdstring.cpp" |
    xargs -P "$(nproc)" -I{} sh -c 'c++ -std=c++20 -O1 -DAS_MAX_PORTABILITY -w -I"$3" -c "$1" -o "$2/$(basename "$1").o"' \
      _ {} "$objects" "$lib/angelscript/include"
  # shellcheck disable=SC2086
  c++ -std=c++20 -O1 -DAS_MAX_PORTABILITY -Wall -Werror $INCLUDES -o "$BATS_FILE_TMPDIR/generic-driver" \
    "$FIXTURES/barb-generic/generic-driver.cpp" "$objects"/*.o -lpthread
}

setup() {
  [[ -n ${BARB_TEST_DIR:-} ]] || skip "no BARb checkout"
}

script() {
  local file="$BATS_TEST_TMPDIR/test.as"
  { echo 'void main() {'; cat; echo '}'; } >"$file"
  run "$BATS_FILE_TMPDIR/generic-driver" "$file"
  [ "$status" -eq 0 ]
}

@test "value types: constructor (OBJLAST), overloaded methods, a reference return, by-value arguments" {
  script <<'AS'
  Vec a(1, 2, 3);
  Vec b = a + Vec(10, 20, 30);
  Vec c = a + 0.5f;
  a[2] = 9;
  Vec h = Half(Vec(2, 4, 6));
  Print(b.x + " " + c.x + " " + a[2] + " " + h.x + " " + h[2]);
AS
  [ "$output" = "11 1.5 9 1 3" ]
}

@test "free functions with the object first or last" {
  script <<'AS'
  Vec a(1, 2, 3);
  Vec m = 2 * a;
  Print(a.Sum() + " " + m.x + " " + m[2]);
AS
  [ "$output" = "6 2 6" ]
}

@test "a method of a base class at a non-zero offset gets the adjusted object" {
  script <<'AS'
  unit.Add(2);
  Print("" + unit.Add(3));
AS
  [ "$output" = "5" ]
}

@test "enums, bools, 64-bit integers, string references and handles" {
  script <<'AS'
  Unit@ u = unit.Self();
  Print(u.GetName() + " " + (u.GetKind() == B) + " " + u.IsKind(B) + " " + u.Big(5000000000));
AS
  [ "$output" = "unit true true 15000000000" ]
}

@test "a method of the object a registered type points to (composite)" {
  script <<'AS'
  Print("" + owner.Get(3));
AS
  [ "$output" = "7" ]
}

@test "global functions bound to an object, overloads by signature" {
  script <<'AS'
  Print(Min(3, 2) + " " + Min(1.5f, 2.5f) + " " + Twice(1.25f) + " " + Twice(4));
AS
  [ "$output" = "2 1.5 2.5 8" ]
}

@test "without AS_MAX_PORTABILITY the macros are the native registration" {
  macro() {
    # shellcheck disable=SC2086
    printf '#include "script/ScriptGeneric.h"\n%s\n' "$1" | c++ -std=c++20 -E -P $INCLUDES -x c++ - | tail -n 1
  }
  [ "$(macro 'CIRCUIT_AS_METHOD(C, m, asCALL_THISCALL)')" = "$(macro 'asMETHOD(C, m), asCALL_THISCALL')" ]
  [ "$(macro 'CIRCUIT_AS_METHODPR(C, m, (int) const, int, asCALL_THISCALL)')" = "$(macro 'asMETHODPR(C, m, (int) const, int), asCALL_THISCALL')" ]
  [ "$(macro 'CIRCUIT_AS_FUNCTION(f, asCALL_CDECL_OBJLAST)')" = "$(macro 'asFUNCTION(f), asCALL_CDECL_OBJLAST')" ]
  [ "$(macro 'CIRCUIT_AS_COMPOSITE(C, m, H, p)')" = "$(macro 'asMETHOD(C, m), asCALL_THISCALL, 0, asOFFSET(H, p), true')" ]
  [ "$(macro 'CIRCUIT_AS_FUNCTIONPR(f, (int), int, asCALL_CDECL)')" = "$(macro 'asFUNCTIONPR(f, (int), int), asCALL_CDECL')" ]
}
