#!/usr/bin/env bats

load helpers

# Builds the command ring's engine side natively with a driver
# (fixtures/render-interface/command-driver.cpp) that writes messages as the
# renderer does and prints what the engine side takes and publishes.
setup_file() {
  local src="$SCRIPTS/../engine/render-interface"
  export DRIVER="$BATS_FILE_TMPDIR/command-driver"
  c++ -std=c++20 -Wall -Wextra -Werror -I"$src" -o "$DRIVER" \
    "$src/RenderInterfaceCommandInbox.cpp" "$src/RenderInterfaceChannel.cpp" "$src/RenderInterfaceClick.cpp" \
    "$src/RenderInterfaceUi.cpp" \
    "$FIXTURES/render-interface/command-driver.cpp"
}

driver() {
  run "$DRIVER" "$@"
  [ "$status" -eq 0 ]
}

@test "a new ring says its slots and message size, nothing written or applied" {
  driver empty
  [ "$output" = "written=0 applied=0 refused=0 selected=0 slots=32 messageBytes=560" ]
}

@test "messages are taken in order and read as a selection and an order" {
  driver take
  [ "${lines[0]}" = "select mode=0 ids=3,7," ]
  [ "${lines[1]}" = "order id=10 options=32 params=100,20.5,300," ]
}

@test "a message of an unknown kind is refused, and the state says how far the engine got" {
  driver take
  [ "${lines[2]}" = "refused" ]
  [ "${lines[3]}" = "written=3 applied=3 refused=1 selected=2 slots=32 messageBytes=560" ]
}

@test "a message is taken once" {
  driver again
  [ "${lines[0]}" = "first=1" ]
  [ "${lines[1]}" = "second=0" ]
}

@test "a slot that does not hold the message written is refused" {
  driver missing
  [ "${lines[0]}" = "taken=0" ]
  [ "${lines[1]}" = "written=1 applied=1 refused=1 selected=0 slots=32 messageBytes=560" ]
}

@test "messages overwritten before they were taken are refused, the newest taken" {
  driver overrun
  [ "${lines[0]}" = "taken=32 first=4 last=35" ]
  [ "${lines[1]}" = "written=35 applied=35 refused=3 selected=0 slots=32 messageBytes=560" ]
}

@test "counts and modes out of range are refused; an empty removal is not" {
  driver malformed
  [ "${lines[0]}" = "refused" ]
  [ "${lines[1]}" = "refused" ]
  [ "${lines[2]}" = "refused" ]
  [ "${lines[3]}" = "select mode=2 ids=" ]
}

@test "an action message is read as its lines, with the modifier keys" {
  driver actions
  [ "${lines[0]}" = "actions options=64 [group set 1]" ]
  [ "${lines[1]}" = "actions options=0 [select AllMap++_ClearSelection_SelectNum_0+] [quitmessage]" ]
}

@test "an action message with no action, or with more text than it holds, is refused" {
  driver actions
  [ "${lines[2]}" = "refused" ]
  [ "${lines[3]}" = "refused" ]
  [ "${lines[4]}" = "refused" ]
}

@test "a request to the data source is read as its number, modifier keys and text; an empty or too long one is refused" {
  driver requests
  [ "${lines[0]}" = "request id=7 options=0 [defs]" ]
  [ "${lines[1]}" = "request id=8 options=32 [spots extra]" ]
  [ "${lines[2]}" = "refused" ]
  [ "${lines[3]}" = "refused" ]
}

@test "click messages are read as the default or the chosen command on their target" {
  driver clicks
  [ "${lines[0]}" = "click default options=16 target=1 id=5 ground=10,2,30" ]
  [ "${lines[1]}" = "click command=90 options=16 target=2 id=12 ground=10,2,30" ]
  [ "${lines[2]}" = "click command=20 options=16 target=0 id=0 ground=10,2,30" ]
}

@test "a click without its ground point or with an unknown target is refused" {
  driver clicks
  [ "${lines[3]}" = "refused" ]
  [ "${lines[4]}" = "refused" ]
}

@test "the selection is published when it changes, under its sequence, with the last click" {
  driver selection
  [ "${lines[0]}" = "sequence=0 click=-1 ids=" ]
  [ "${lines[1]}" = "sequence=2 click=-1 ids=4,9," ]
  [ "${lines[2]}" = "sequence=2 click=-1 ids=4,9," ]
  [ "${lines[3]}" = "sequence=4 click=20 ids=9," ]
}

@test "a selection larger than the ring holds keeps its count and its first ids" {
  driver selection
  [ "${lines[4]}" = "count=2053 last=2047" ]
}

@test "a click's order takes a unit, a feature or the ground as the command's type says" {
  driver params
  [ "${lines[0]}" = "icon=" ]
  [ "${lines[1]}" = "map=10,2,30," ]
  [ "${lines[2]}" = "unit-on-ground=none" ]
  [ "${lines[3]}" = "unit-or-map-on-unit=5," ]
  [ "${lines[4]}" = "unit-or-map-on-feature=10,2,30," ]
}

@test "a feature's id follows the unit ids, and an area command needs a target unless chosen" {
  driver params
  [ "${lines[5]}" = "reclaim-on-feature=1012," ]
  [ "${lines[6]}" = "reclaim-on-unit=5," ]
  [ "${lines[7]}" = "reclaim-on-ground=none" ]
  [ "${lines[8]}" = "resurrect-on-unit=none" ]
  [ "${lines[9]}" = "area-attack-chosen=10,2,30,0," ]
}

@test "a rectangle command takes the ground only when chosen; a building is not placed by a click" {
  driver params
  [ "${lines[10]}" = "rectangle-on-ground=none" ]
  [ "${lines[11]}" = "rectangle-chosen=10,2,30," ]
  [ "${lines[12]}" = "building=none" ]
}

@test "a UI input message is read as its lines; one with none is refused" {
  driver ui
  [ "${lines[0]}" = "ui input [view 800 600] [press 10 20 1]" ]
  [ "${lines[1]}" = "refused" ]
}

@test "the UI channel holds the draw tick's statistics and the published draw list" {
  driver ui
  [ "${lines[2]}" = "sequence=4 published=1 truncated=0 drawn=1 ms=0.5 taken=0 stats=T grid 1 0.5 list=U 1 800 600" ]
}

@test "a draw list too long is refused and counted; the last one stays" {
  driver ui
  [ "${lines[3]}" = "too long=0" ]
  [ "${lines[4]}" = "sequence=6 published=1 truncated=1 drawn=2 ms=0.8 taken=0 stats=T grid 2 0.75 list=U 1 800 600" ]
}

@test "statistics longer than the channel's room are cut" {
  driver ui
  [ "${lines[5]}" = "stats bytes=4096" ]
}

@test "the page's UI input is taken once, in order, and counted; none is kept when too much waits" {
  driver ui-input
  [ "${lines[0]}" = "taken=3 then=0 counted=3" ]
  [ "${lines[1]}" = "kept=1 full=0" ]
}

@test "a key message is read as its edge, key code, scan code and modifier keys; an unknown edge is refused" {
  driver keys
  [ "${lines[0]}" = "key edge=1 key=97 scan=4 options=64" ]
  [ "${lines[1]}" = "key edge=2 key=97 scan=4 options=64" ]
  [ "${lines[2]}" = "key edge=0 key=27 scan=41 options=0" ]
  [ "${lines[3]}" = "refused" ]
}

@test "the last key press's actions are published under their sequence, whole lines only" {
  driver key-report
  [ "${lines[0]}" = "sequence=0 message=0 micros=0 actions=" ]
  [ "${lines[1]}" = "sequence=2 message=3 micros=120 actions=select AllMap++_ClearSelection_SelectNum_0+|quitmessage" ]
  [ "${lines[2]}" = "sequence=4 message=4 micros=7 actions=" ]
  [ "${lines[3]}" = "length=$((1 + 1 + 254))" ]
}
