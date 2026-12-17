#!/usr/bin/env bash
# Native unit tests of the engine module's engine-free code (engine/tests/), with
# engine/tests/StandIn.cpp in place of the engine. No engine, no Emscripten.
#
# Usage: scripts/engine-unit-tests.sh
#   CXX=...                 compiler (default clang++-23, else c++)
#   ENGINE_TESTS_DIR=...    object folder, kept between runs (default a temporary one)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
engine="$root/engine"
cxx="${CXX:-$(command -v clang++-23 || command -v c++)}"
if [[ -n ${ENGINE_TESTS_DIR:-} ]]; then
	out=$ENGINE_TESTS_DIR
	mkdir -p "$out"
else
	out=$(mktemp -d)
	trap 'rm -rf "$out"' EXIT
fi

flags=(-std=c++20 -O1 -g -Wall -Wextra -Werror
	-I"$engine/spring" -I"$engine/render-interface" -I"$engine/render-interface/generated"
	-I"$engine/recorder" -I"$engine/tests")

sources=("$engine"/render-interface/*.cpp "$engine"/recorder/*.cpp "$engine"/tests/*.cpp)

object_of() {
	echo "$out/$(echo "$1" | sed "s|$engine/||; s|/|_|g").o"
}

# Compiles one source, unless its object is newer than it and than every header of the module.
compile() {
	local source=$1 object
	object=$(object_of "$source")
	if [[ $object -nt $source && -z $(find "$engine" -name '*.h' -newer "$object" -print -quit) ]]; then
		return 0
	fi
	# shellcheck disable=SC2086 # FLAGS is the flags, split on spaces
	"$cxx" $FLAGS -c "$source" -o "$object"
}
export -f object_of compile
export cxx out engine
export FLAGS="${flags[*]}"

objects=()
for source in "${sources[@]}"; do
	objects+=("$(object_of "$source")")
done
# shellcheck disable=SC2016 # the child shell expands $1
printf '%s\0' "${sources[@]}" | xargs -0 -n 1 -P "$(nproc)" bash -c 'compile "$1"' _
"$cxx" "${objects[@]}" -lz -lpthread -o "$out/engine-unit-tests"
"$out/engine-unit-tests"
