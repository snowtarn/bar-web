#!/usr/bin/env bash
# Rewrite BARb's AngelScript registrations for the generic calling convention:
# `asMETHOD(c, m), asCALL_X` (and asMETHODPR, asFUNCTION, asFUNCTIONPR) becomes
# `CIRCUIT_AS_METHOD(c, m, asCALL_X)`; `asMETHOD(c, m), asCALL_THISCALL, 0,
# asOFFSET(h, member), true` becomes `CIRCUIT_AS_COMPOSITE(c, m, h, member)`.
# The macros live in BARb's ScriptGeneric.h (BARb patch). Comment lines are skipped.
# Each rewritten file gets ScriptGeneric.h included after angelscript.h or its first script/ include.
#
# Usage: scripts/barb-generic-wrappers.sh <file>...
#   Rewrites in place; prints each file's registration count.

set -euo pipefail

rewrite() {
  perl -0pi -e '
    my $count = 0;
    my $parens = qr/(\((?:[^()]++|(?-1))*\))/;
    my @lines = split /(?<=\n)/;
    for (@lines) {
      next if /^\s*\/\//;
      $count += s/\basMETHOD\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*,\s*asCALL_THISCALL\s*,\s*0\s*,\s*asOFFSET\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*,\s*true\b/CIRCUIT_AS_COMPOSITE($1, $2, $3, $4)/g;
      $count += s/\bas(METHOD|METHODPR|FUNCTION|FUNCTIONPR)\s*$parens\s*,\s*(asCALL_\w+)/
        "CIRCUIT_AS_$1" . substr($2, 0, -1) . ", $3)"/ge;
    }
    $_ = join "", @lines;
    if ($count > 0 && !/ScriptGeneric\.h/) {
      s/^(#include "[^"]*angelscript\.h"\n)/$1#include "script\/ScriptGeneric.h"\n/m
        or s/^(#include "script\/[^"]+"\n)/$1#include "script\/ScriptGeneric.h"\n/m
        or die "$ARGV: no include to put ScriptGeneric.h after\n";
    }
    print STDERR "$ARGV: $count\n";
  ' "$1"
}

main() {
  [[ $# -gt 0 ]] || { echo "usage: $0 <file>..." >&2; exit 2; }
  local file
  for file in "$@"; do
    rewrite "$file"
  done
}

main "$@"
