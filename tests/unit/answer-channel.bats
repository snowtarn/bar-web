#!/usr/bin/env bats

load helpers

# Builds the answer ring's engine side natively with a driver
# (fixtures/render-interface/answer-driver.cpp) that queues answers and prints
# the chunks the ring then holds, as the renderer reads them.
setup_file() {
  local src="$SCRIPTS/../engine/render-interface"
  export DRIVER="$BATS_FILE_TMPDIR/answer-driver"
  c++ -std=c++20 -Wall -Wextra -Werror -I"$src" -o "$DRIVER" \
    "$src/RenderInterfaceAnswerOutbox.cpp" "$FIXTURES/render-interface/answer-driver.cpp"
}

driver() {
  run "$DRIVER" "$@"
  [ "$status" -eq 0 ]
}

@test "a new ring says its slots and chunk size, nothing written or taken" {
  driver empty
  [ "$output" = "written=0 taken=0 slots=16 chunkBytes=16404 waiting=0" ]
}

@test "a short answer is one chunk with its text" {
  driver small
  [ "${lines[0]}" = "written=1 taken=0 slots=16 chunkBytes=16404 waiting=0" ]
  [ "${lines[1]}" = "chunk 1: request=7 index=0/1 status=0 length=5 first=h" ]
  [ "${lines[2]}" = "text=hello" ]
}

@test "a long answer is cut into chunks, the last one short" {
  driver large
  [ "${lines[1]}" = "chunk 1: request=8 index=0/3 status=0 length=16384 first=a" ]
  [ "${lines[2]}" = "chunk 2: request=8 index=1/3 status=0 length=16384 first=a" ]
  [ "${lines[3]}" = "chunk 3: request=8 index=2/3 status=0 length=100 first=b" ]
}

@test "an empty answer, and one with no source, is one empty chunk with its status" {
  driver none
  [ "${lines[1]}" = "chunk 1: request=1 index=0/1 status=0 length=0 first=-" ]
  [ "${lines[2]}" = "chunk 2: request=2 index=0/1 status=1 length=0 first=-" ]
}

@test "answers are written in the order they were queued" {
  driver order
  [ "${lines[0]}" = "chunk 1: request=3 index=0/1 status=0 length=1 first=x" ]
  [ "${lines[1]}" = "chunk 2: request=4 index=0/1 status=2 length=0 first=-" ]
}

@test "chunks wait while the ring is full and are written as the renderer takes them" {
  driver full
  [ "${lines[0]}" = "written=16 taken=0 slots=16 chunkBytes=16404 waiting=4" ]
  [ "${lines[1]}" = "written=16 taken=0 slots=16 chunkBytes=16404 waiting=4" ]
  [ "${lines[2]}" = "written=20 taken=16 slots=16 chunkBytes=16404 waiting=0" ]
  [ "${lines[3]}" = "chunk 17: request=9 index=16/20 status=0 length=16384 first=z" ]
  [ "${lines[6]}" = "chunk 20: request=9 index=19/20 status=0 length=16379 first=z" ]
}
