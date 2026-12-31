#!/usr/bin/env bats

load helpers

# Builds the recorder's block diff natively with the render interface's
# block writer and a driver (fixtures/recorder/block-diff-driver.cpp) that publishes
# frames as the exporter does and replays the patches into a zeroed copy.
setup_file() {
  local src="$SCRIPTS/../engine/render-interface" recorder="$SCRIPTS/../engine/recorder"
  export DRIVER="$BATS_FILE_TMPDIR/block-diff-driver"
  c++ -std=c++20 -Wall -Wextra -Werror -I"$src" -I"$recorder" -o "$DRIVER" \
    "$src/RenderInterfaceBlock.cpp" "$src/RenderInterfacePieces.cpp" "$src/RenderInterfaceShots.cpp" \
    "$src/RenderInterfaceFeatureTable.cpp" "$src/RenderInterfaceOrientation.cpp" "$src/RenderInterfaceTerrain.cpp" \
    "$recorder/RecorderBlockDiff.cpp" "$recorder/RecorderSink.cpp" "$recorder/RecorderTracks.cpp" \
    "$FIXTURES/recorder/block-diff-driver.cpp" -lz -pthread
  export HOOK_DRIVER="$BATS_FILE_TMPDIR/hook-driver"
  c++ -std=c++20 -Wall -Wextra -Werror -I"$FIXTURES/recorder/engine" -I"$SCRIPTS/../engine/recoil/recorder" \
    -I"$recorder" -I"$src" -I"$src/generated" -o "$HOOK_DRIVER" \
    "$src/RenderInterfaceBlock.cpp" "$recorder/RecorderBlockDiff.cpp" "$recorder/RecorderSink.cpp" \
    "$recorder/RecorderTracks.cpp" "$SCRIPTS/../engine/recoil/recorder/RecorderHook.cpp" \
    "$FIXTURES/recorder/hook-driver.cpp" -lz -pthread
}

driver() {
  run "$DRIVER" "$@"
  [ "$status" -eq 0 ]
}

# Plays the games of hook-driver.cpp's $1; they record into $BATS_TEST_TMPDIR.
games() {
  run "$HOOK_DRIVER" "$1" "$BATS_TEST_TMPDIR"
  [ "$status" -eq 0 ]
}

# Game $1's checksum log has the frames 0 to 3, each once: five were played.
all_checksums() {
  [ "$(cut -d ' ' -f 1 "$BATS_TEST_TMPDIR/$1.txt" | xargs)" = "0 1 2 3" ]
}

@test "the raw file's header names the format, the layout version, the block's size and what the block has more" {
  driver header
  local version size
  # the driver prints the header's words in hex
  version=$(printf %x "$(grep -oE 'LAYOUT_VERSION = [0-9]+' "$SCRIPTS/../engine/render-interface/generated/RenderInterfaceLayout.h" | grep -oE '[0-9]+')")
  read -r _ _ _ _ _ size _ <<<"${lines[0]}"
  [[ ${lines[0]} == "32 bytes: 57525242 2 $version $size 1 0 0 0" ]]
  ((16#$size > 0))
}

@test "the patches of each frame rebuild everything a renderer reads" {
  driver frames
  [[ ${lines[0]} == "frame 7: "*"differing: none" ]]
  [[ ${lines[1]} == "frame 8: "*"differing: none" ]]
  [[ ${lines[2]} == "frame 9: "*"differing: none" ]]
}

@test "a frame in which only the units moved carries only the slot and the counters" {
  driver frames
  [ "${lines[2]}" = "frame 9: 4 patches, 212 bytes, differing: none" ]
}

@test "changed pieces, shots, a team colour, a removed feature and team states are carried as their changes" {
  driver frames
  [ "${lines[1]}" = "frame 8: 12 patches, 804 bytes, differing: none" ]
}

@test "a terrain change carries the log's header, its record and the heights of the rectangle, a row each" {
  driver frames
  [ "${lines[3]}" = "frame 10: 8 patches, 300 bytes, differing: none" ]
}

@test "view flags, grid, radar errors and details are stored as track entries when they change" {
  driver tracks
  [ "${lines[0]}" = "frame 0: 6 tracks" ]
  [ "${lines[1]}" = "track 1 key 1, 16 bytes: 1 1 3 2" ]
  [ "${lines[2]}" = "track 2 key 1, 4 bytes: 196609" ]
  [ "${lines[4]}" = "track 5 key 1, 320 bytes: 0 0 0 0 0 0 0 0" ]
  [ "${lines[5]}" = "track 4 key 1, 176 bytes: 1 1 1120403456 0 0 0 0 0" ]
  [ "${lines[7]}" = "end of record: yes" ]
}

@test "a second frame stores only the flags, the radar list and the details that changed (with rally orders)" {
  driver tracks
  [ "${lines[8]}" = "frame 1: 3 tracks" ]
  [ "${lines[9]}" = "track 1 key 1, 8 bytes: 3 1" ]
  [ "${lines[10]}" = "track 3 key 1, 0 bytes:" ]
  [ "${lines[11]}" = "track 4 key 3, 144 bytes: 1 1 1109393408 0 0 0 0 0" ]
}

@test "the file sink truncates the file it opens and writes every byte" {
  driver sink "$BATS_TEST_TMPDIR/raw"
  [ "${lines[0]}" = "written 32 bytes" ]
  [ "$(stat -c %s "$BATS_TEST_TMPDIR/raw")" -eq 32 ]
}

@test "a file name ending in .gz is written gzip-compressed" {
  driver sink "$BATS_TEST_TMPDIR/raw.gz"
  [ "$(gzip -dc "$BATS_TEST_TMPDIR/raw.gz" | wc -c)" -eq 32 ]
}

@test "a gzip stream larger than the writer's queue arrives whole and in order" {
  driver stream "$BATS_TEST_TMPDIR/raw.gz" 20
  driver stream "$BATS_TEST_TMPDIR/raw" 20
  [ "${lines[0]}" = "written 83886080 bytes" ]
  gzip -dc "$BATS_TEST_TMPDIR/raw.gz" | cmp - "$BATS_TEST_TMPDIR/raw"
}

@test "a gzip write that fails shows in a later write" {
  ln -s /dev/full "$BATS_TEST_TMPDIR/full.gz"
  run "$DRIVER" stream "$BATS_TEST_TMPDIR/full.gz" 20
  [ "$status" -eq 3 ]
  [[ ${lines[0]} == "write "*" failed: "* ]]
}

@test "a FIFO gets a 1 MiB buffer, so that a whole 8v8 frame goes into it at once" {
  mkfifo "$BATS_TEST_TMPDIR/raw.fifo"
  driver pipe-size "$BATS_TEST_TMPDIR/raw.fifo"
  [ "${lines[0]}" = "pipe 1048576 bytes" ]
}

@test "a game that is quit before its end leaves a whole recording and closed files" {
  games quit
  [ "${lines[0]}" = "0 open" ]
  gzip -t "$BATS_TEST_TMPDIR/first.gz"
  all_checksums first
}

@test "after a reload each game's files hold that game alone" {
  games reload
  [ "${lines[0]}" = "0 open" ]
  [ "${lines[1]}" = "0 open" ]
  cmp <(gzip -dc "$BATS_TEST_TMPDIR/first.gz") <(gzip -dc "$BATS_TEST_TMPDIR/second.gz")
  all_checksums first
  all_checksums second
}

@test "a team's death within the game does not end the recording" {
  games quit
  mv "$BATS_TEST_TMPDIR/first.gz" "$BATS_TEST_TMPDIR/quit.gz"
  games death
  cmp <(gzip -dc "$BATS_TEST_TMPDIR/quit.gz") <(gzip -dc "$BATS_TEST_TMPDIR/first.gz")
  all_checksums first
}
