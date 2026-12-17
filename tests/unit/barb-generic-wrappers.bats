#!/usr/bin/env bats

load helpers

# Rewrites a fixture with each kind of registration BARb has and compares the result.
setup() {
  FILE="$BATS_TEST_TMPDIR/Registrations.cpp"
  cp "$FIXTURES/barb-generic/Registrations.cpp" "$FILE"
  run "$SCRIPTS/barb-generic-wrappers.sh" "$FILE"
  [ "$status" -eq 0 ]
}

line() {
  grep -F "$1" "$FILE"
}

@test "says how many registrations it rewrote" {
  [ "$output" = "$FILE: 5" ]
}

@test "methods, overloads with nested parentheses and global functions bound to an object" {
  [[ $(line '"int Get() const"') == *'CIRCUIT_AS_METHOD(T, Get, asCALL_THISCALL)); ASSERT'* ]]
  [[ $(line 'opIndex') == *'CIRCUIT_AS_METHODPR(T, operator[], (const int), float&, asCALL_THISCALL)); ASSERT'* ]]
  [[ $(line 'AiMin') == *'CIRCUIT_AS_METHODPR(CInitScript, Min<int>, (int, int) const, int, asCALL_THISCALL_ASGLOBAL), this);'* ]]
}

@test "a template function in parentheses" {
  [[ $(line 'opCast') == *'CIRCUIT_AS_FUNCTION((RefCast<Base, Derived>), asCALL_CDECL_OBJLAST)); ASSERT'* ]]
}

@test "a composite registration loses its offset arguments to the macro" {
  [[ $(line 'dictionary') == *'CIRCUIT_AS_COMPOSITE(S, Get, M, script)); ASSERT'* ]]
}

@test "comment lines and the message callback stay as they were" {
  line '//	r = engine->RegisterObjectMethod("T", "int Old()", asMETHOD(T, Old), asCALL_THISCALL);'
  line 'SetMessageCallback(asMETHOD(CScriptManager, MessageCallback), this, asCALL_THISCALL)'
}

@test "the header is included after angelscript.h, once" {
  [ "$(sed -n 3p "$FILE")" = '#include "script/ScriptGeneric.h"' ]
  run "$SCRIPTS/barb-generic-wrappers.sh" "$FILE"
  [ "$output" = "$FILE: 0" ]
  [ "$(grep -c ScriptGeneric.h "$FILE")" -eq 1 ]
}
