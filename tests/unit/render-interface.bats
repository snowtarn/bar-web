#!/usr/bin/env bats

load helpers

# Builds the render interface's block writer natively with a driver
# (fixtures/render-interface/block-driver.cpp) that publishes frames, tables and
# answers to the renderer's requests.
setup_file() {
  local src="$SCRIPTS/../engine/render-interface"
  export DRIVER="$BATS_FILE_TMPDIR/block-driver"
  c++ -std=c++20 -Wall -Wextra -Werror -I"$src" -I"$SCRIPTS/../engine/spring" -o "$DRIVER" \
    "$src/RenderInterfaceBlock.cpp" "$src/RenderInterfacePieces.cpp" "$src/RenderInterfaceShots.cpp" \
    "$src/RenderInterfaceFeatureTable.cpp" "$src/RenderInterfaceOrientation.cpp" "$src/RenderInterfaceIconTypes.cpp" \
    "$src/RenderInterfaceGrid.cpp" "$src/RenderInterfaceGameLog.cpp" "$src/RenderInterfaceSoundItems.cpp" \
    "$src/RenderInterfaceOrders.cpp" "$src/RenderInterfaceTerrain.cpp" \
    "$FIXTURES/render-interface/block-driver.cpp"
}

driver() {
  run "$DRIVER" "$@"
  [ "$status" -eq 0 ]
}

@test "the header describes the layout" {
  driver header
  [[ ${lines[0]} == "magic=46495242 version=13 headerBytes=256 blockBytes=79680 state=0 maxUnits=4" ]]
  [[ ${lines[1]} == "unitRecordBytes=32 frameSlotCount=2 frameSlotOffset=2176 frameSlotBytes=320 frameSlotCapacity=8" ]]
  [[ ${lines[2]} == "heightmapOffset=1088 heightmapWidth=3 heightmapHeight=2 squareSize=8 cameraInOffset=256 cameraEchoOffset=320" ]]
}

@test "the header places the map description, the requests and the unit and team tables" {
  driver header
  [[ ${lines[3]} == "mapInfoOffset=768 unitDefsOffset=1152 teamsOffset=1984 playbackInOffset=384 playbackStatusOffset=416 assetRequestOffset=448 assetResponseOffset=704" ]]
  [[ ${lines[6]} == "unitDefs count=3 recordBytes=256 recordsOffset=16 teams count=2 recordBytes=64 recordsOffset=16" ]]
}

@test "the header places the lighting record after the map description" {
  driver header
  [[ ${lines[4]} == "lightingOffset=1024" ]]
}

@test "the header places the piece directory and pool after the frame slots" {
  driver header
  [[ ${lines[5]} == "pieceDirectoryOffset=2816 piecePoolOffset=2880 piecePoolCapacity=8 pieceRecordBytes=16" ]]
}

@test "the header places the weapon definitions, projectile table and event ring after the pool" {
  driver header
  [[ ${lines[7]} == "weaponDefsOffset=3008 count=2 recordBytes=192 projectilesOffset=3456 capacity=4 recordBytes=64 recordsOffset=32 eventsOffset=3776 capacity=4 recordBytes=48 recordsOffset=32" ]]
}

@test "the header places the feature definitions and feature table after the event ring" {
  driver header
  [[ ${lines[8]} == "featureDefsOffset=4032 count=3 recordBytes=256 featuresOffset=4864 capacity=4 recordBytes=32 recordsOffset=32" ]]
}

@test "the header places the icon types and builder list after the feature table" {
  driver header
  [[ ${lines[9]} == "iconTypesOffset=5056 count=2 recordBytes=128 buildersOffset=5376 capacity=2 recordBytes=32 recordsOffset=32 frame=-1" ]]
}

@test "the header places the ground record after the builder list" {
  driver header
  [[ ${lines[10]} == "groundOffset=5504 ordersRequestOffset=12608 ordersOffset=12928" ]]
}

@test "the header places the team states, players, view and details after the ground record" {
  driver header
  [[ ${lines[0]} == *"blockBytes=79680 "* ]]
  [ "${lines[11]}" = "teamStatesOffset=6656 playersOffset=6848 viewRequestOffset=7040 viewOffset=7104 detailsRequestOffset=7424 detailsOffset=7488" ]
  [ "${lines[12]}" = "view allyTeam=-1 unitFlagsOffset=64 capacity=4 gridOffset=128 grid=2x1 cell=64 radarOffset=192 capacity=4" ]
}

@test "the header places the team statistics and game event log after the details" {
  driver header
  [ "${lines[13]}" = "teamStatisticsOffset=11584 count=2 recordBytes=80 recordsOffset=32 historyFrames=450 frame=-1 gameEventsOffset=11776 capacity=3 recordBytes=16 recordsOffset=32 count=0" ]
}

@test "the header places the sound item table after the game event log" {
  driver header
  [ "${lines[14]}" = "soundItemsOffset=11904 count=2 recordBytes=256 recordsOffset=16" ]
}

@test "the header places the water record after the sound item table" {
  driver header
  [ "${lines[15]}" = "waterOffset=12480" ]
}

@test "the header places the terrain log after the orders answer, empty" {
  driver header
  [ "${lines[16]}" = "terrainOffset=79552 capacity=4 recordBytes=16 recordsOffset=32 written=0 frame=-1" ]
}

@test "a frame without terrain changes writes nothing" {
  driver terrain
  [ "${lines[0]}" = "published=0 sequence=0 written=0 frame=-1 heights=1,2,3,4,5,6, log=0:0,0-0,0 0:0,0-0,0 0:0,0-0,0 0:0,0-0,0 " ]
}

@test "a changed rectangle's heights are copied into the heightmap and the rectangle logged once" {
  driver terrain
  [ "${lines[1]}" = "published=1 sequence=2 written=1 frame=6 heights=1,20,3,4,50,6, log=6:1,0-1,1 0:0,0-0,0 0:0,0-0,0 0:0,0-0,0 " ]
}

@test "a rectangle past the map's edge is clamped to it, one wholly outside is dropped" {
  driver terrain
  [ "${lines[2]}" = "published=1 sequence=4 written=2 frame=7 heights=1,20,30,4,50,60, log=6:1,0-1,1 7:2,0-2,1 0:0,0-0,0 0:0,0-0,0 " ]
}

@test "more rectangles in a frame than the log takes per frame are logged as their bounding rectangle" {
  driver terrain
  [ "${lines[3]}" = "published=1 sequence=6 written=3 frame=8 heights=10,20,30,4,50,60, log=6:1,0-1,1 7:2,0-2,1 8:0,0-1,0 0:0,0-0,0 " ]
}

@test "the terrain log wraps round its capacity" {
  driver terrain
  [ "${lines[4]}" = "published=3 sequence=8 written=6 frame=9 heights=10,20,30,4,50,60, log=9:0,1-0,1 9:1,1-1,1 8:0,0-1,0 9:0,0-0,0 " ]
}

@test "the water record carries the map's sea floor and surface terms" {
  driver water
  [ "${lines[0]}" = "flags=1 absorb=0.03,0.02,0.009 base=0.05,0.7,0.6 min=0,0.01,0.01 alpha=0.1 ambient=1" ]
  [ "${lines[1]}" = "specular=0.5,0.5,0.5 factor=1.4 power=40 fresnel=0.08,1.6,8" ]
}

@test "a sound name resolves to its sounds.lua item, whatever its case, with the item's values" {
  driver sounds
  [ "${lines[0]}" = "FlashEMG: id=1 flags=3 name=flashemg file=sounds/weapons/flashemg.wav gain=0.36 gainMod=0.06 pitch=1 pitchMod=0.17 rolloff=1.4 maxDist=0 priority=0 maxConcurrent=7" ]
  [ "${lines[2]}" = "flashemg: id=1 flags=3 name=flashemg file=sounds/weapons/flashemg.wav gain=0.36 gainMod=0.06 pitch=1 pitchMod=0.17 rolloff=1.4 maxDist=0 priority=0 maxConcurrent=7" ]
}

@test "a sound item's values parse as the engine's: in3d 0, a maximum distance, defaults for the rest" {
  driver sounds
  [ "${lines[1]}" = "xplomed2: id=2 flags=1 name=xplomed2 file=sounds/weapons/xplomed2.wav gain=1 gainMod=0 pitch=1 pitchMod=0 rolloff=1 maxDist=3000 priority=1 maxConcurrent=16" ]
}

@test "a name that is no item plays sounds/<name>.wav, or the file it names, with the default item's values" {
  driver sounds
  [ "${lines[3]}" = "beep: id=3 flags=3 name=sounds/beep.wav file=sounds/beep.wav gain=0.5 gainMod=0 pitch=1 pitchMod=0 rolloff=1 maxDist=0 priority=0 maxConcurrent=16" ]
  [ "${lines[4]}" = "sounds/ui/click.ogg: id=4 flags=3 name=sounds/ui/click.ogg file=sounds/ui/click.ogg gain=0.5 gainMod=0 pitch=1 pitchMod=0 rolloff=1 maxDist=0 priority=0 maxConcurrent=16" ]
}

@test "a missing or empty sound name is sound 0, and a name asked for again keeps its id" {
  driver sounds
  [[ ${lines[5]} == "missing: id=0 flags=0 "* ]]
  [[ ${lines[6]} == ": id=0 flags=0 "* ]]
  [ "${lines[7]}" = "again: FlashEMG=1 count=5" ]
}

@test "a Sound event carries the sound, channel, position, volume, source and flags" {
  driver sounds
  [ "${lines[8]}" = "event frame=8 type=5 kind=1 sound=2 position=4,5,4 volume=2.5 unit=1 team=1 flags=1" ]
  [ "${lines[9]}" = "event frame=9 kind=4 sound=1 unit=4294967295 team=255 flags=2" ]
}

@test "team statistics are written only when a value changed" {
  driver teamstatistics
  [ "${lines[0]}" = "written=1 unchanged=0 changed=1 sequence=4 frame=90" ]
}

@test "game events: an ally team's first tier 2 and tier 3 units, a skipped tier marked too" {
  driver gamelog
  [ "${lines[0]}" = "pending=1" ]
  [ "${lines[1]}" = "published=1" ]
  [ "${lines[3]}" = "frame=11 kind=2 team=1 allyTeam=1 def=6 unit=101" ]
  [ "${lines[4]}" = "frame=20 kind=2 team=0 allyTeam=0 def=7 unit=103" ]
  [ "${lines[5]}" = "frame=20 kind=3 team=0 allyTeam=0 def=7 unit=103" ]
}

@test "game events: the log keeps what fits and counts the rest as lost" {
  driver gamelog
  [ "${lines[2]}" = "published=2" ]
  [ "${lines[6]}" = "count=3 lost=4 sequence=4" ]
}

@test "customParams values read as flags and whole numbers" {
  driver params
  [ "${lines[0]}" = "flag(1)=1 flag(true)=1 flag(0)=0 flag(false)=0 flag()=0" ]
  [ "${lines[1]}" = "number(2)=2 number(3.0)=3 number()=0 number(x)=0 number(-1)=0" ]
}

@test "team states are written in a frame only when a value changed" {
  driver teamstates
  [ "${lines[0]}" = "count=2 recordBytes=64 recordsOffset=32 frame=-1" ]
  [ "${lines[1]}" = "written=1 unchanged=0 changed=1 sequence=4 frame=7" ]
}

@test "players are written only when a record changed" {
  driver players
  [ "${lines[0]}" = "count=2 recordBytes=64 written=1 unchanged=0 changed=1 sequence=4" ]
}

@test "a view request is read once; the status names the ally team and the frame it applies from" {
  driver view
  [ "${lines[0]}" = "none=0 read=1 allyTeam=1 again=0" ]
  [ "${lines[1]}" = "status sequence=2 allyTeam=1 sinceFrame=9 requestSequence=2" ]
}

@test "unit flags store only the bytes that changed; ids beyond the capacity are skipped" {
  driver view
  [ "${lines[2]}" = "flags changed=2 then=0 unit1=5 unit3=18 frame=10 (id 9 is beyond the capacity)" ]
}

@test "the grid is written when a cell changed or the ally team did; radar errors every time" {
  driver view
  [ "${lines[3]}" = "grid written=1 unchanged=0 otherTeam=1 frame=17 allyTeam=0 cells=3,4" ]
  [ "${lines[4]}" = "radar written=1 count=1" ]
}

@test "grid cells take each map at the square holding the cell's middle; jammers jam radar; global sight sees all" {
  driver grid
  [ "${lines[0]}" = "cells=5 4 6 2 8 0 2 3 " ]
  [ "${lines[1]}" = "global=7,3" ]
}

@test "a details request is read once and answered with its sequence, the commands at offset 512" {
  driver details
  [ "${lines[0]}" = "none=0 read=1 unitId=7" ]
  [ "${lines[1]}" = "sequence=2 requestSequence=2 unitId=7 status=1 commandsOffset=512 commandBytes=32 commands=3 name=Bot Lab" ]
}

@test "the ground record carries the map's splats, ground light and texture names" {
  driver ground
  [ "${lines[0]}" = "flags=1 scales=0.016,0.016,0.004,0.006 mults=1.4,0.6,0.6,0.5 diffuse=1,0.75,0.5" ]
  [ "${lines[1]}" = "distr=maps/splat_distribution.dds normal1=maps/cliff_dnts.tga normal2= normal4=maps/sand_dnts.tga blend=maps/normals.dds specular=maps/specular.dds" ]
}

@test "icon types: the engine's default first, then by name; unknown names get the default" {
  driver icons
  [ "${lines[0]}" = "count=3 default=0 air=1 ship=2 unknown=0" ]
  [ "${lines[1]}" = "default bitmaps/defaultradardot.png flags=1 size=1 distance=1 uv=0,0,1,1" ]
  [ "${lines[3]}" = "ship icons/ship.png flags=3 size=2 distance=1 uv=0,0,1,1" ]
}

@test "icon types: a game's own default replaces the engine's" {
  driver icons
  [ "${lines[4]}" = "own default: count=2 first=icons/own_default.png" ]
}

@test "the builder list is written whole each frame, cut at its capacity, under one sequence bump" {
  driver builders
  [ "${lines[0]}" = "wrote=2 count=2 frame=5 sequence=2" ]
  [ "${lines[1]}" = "wrote=0 count=0 frame=6 sequence=4" ]
}

@test "orientations are unit quaternions with w >= 0, in 32767ths" {
  driver orientation
  [ "${lines[0]}" = "heading 0: 0 0 0 32767" ]
  [ "${lines[1]}" = "heading pi/2: 0 23170 0 23170" ]
  [ "${lines[2]}" = "heading -pi/2: 0 -23170 0 23170" ]
  [ "${lines[4]}" = "PackHeading pi/2: 0 23170 0 23170" ]
}

@test "a tilted or banked object's quaternion turns its up direction" {
  driver orientation
  [ "${lines[5]}" = "slope 0.5: 0 0 8107 31748" ]
  [ "${lines[6]}" = "rolled: 0 0 -23170 23170" ]
}

@test "fractions are clamped to 0..1 in 65535ths, NaN as 0" {
  driver orientation
  [ "${lines[7]}" = "fractions: 0 32768 65535 65535 0 0" ]
}

@test "the orientation cache converts only directions that changed" {
  driver orientation
  [ "${lines[8]}" = "cache conversions: 2" ]
}

@test "feature slots are written in place under their sequence, ids out of range refused" {
  driver features
  [ "${lines[0]}" = "write 1: 1, write 4: 0" ]
  [ "${lines[1]}" = "feature 1: sequence 2 frame 5 def 1 team 3 flags 1 at 8 0 0" ]
  [ "${lines[2]}" = "live 2 writes 2" ]
  [ "${lines[3]}" = "feature 1: sequence 4 frame 6 def 1 team 3 flags 1 at 9 0 0" ]
}

@test "a removed feature's slot is emptied once, under a new sequence, and announced" {
  driver features
  [ "${lines[4]}" = "remove 3: 1, remove 3 again: 0, remove 0: 0" ]
  [ "${lines[5]}" = "feature 3: sequence 4 frame 7 def 1 team 3 flags 0 at 16 0 0" ]
  [ "${lines[6]}" = "live 1 writes 4" ]
  [ "${lines[7]}" = "event: frame 7 type 4 def 1 id 3 team 3 flags 2 at 16" ]
}

@test "projectile slots: the lowest free one is taken, and the end follows the highest in use" {
  driver slots
  [ "${lines[0]}" = "acquired 0 1 2, end 3" ]
  [ "${lines[1]}" = "released 1: end 3, in use 2, next 1" ]
  [ "${lines[2]}" = "released 2: end 2" ]
  [ "${lines[3]}" = "released all: end 0, in use 0" ]
  [ "${lines[4]}" = "130 acquired: last 129, then full, end 130" ]
}

@test "the projectile table takes projectiles until it is full, and counts the ones without room" {
  driver projectiles
  [ "${lines[0]}" = "add 10: 0" ]
  [ "${lines[3]}" = "add 13: 3" ]
  [ "${lines[4]}" = "add 14: full" ]
  [ "${lines[5]}" = "slotsInUse=4 liveCount=4 noRoom=1" ]
}

@test "a corrected keyframe is flagged; a removed projectile's slot is emptied under a new sequence" {
  driver projectiles
  [ "${lines[6]}" = "slot 1: sequence=4 frame=6 id=11 kind=1 flags=3 position=20,1,0" ]
  [ "${lines[7]}" = "slot 3: sequence=4 frame=5 id=13 kind=0 flags=0 position=13,0,0" ]
  [ "${lines[8]}" = "slotsInUse=2 liveCount=2 noRoom=1" ]
}

@test "a keyframe predicts the engine's ballistic steps exactly, and is due again half an elmo off" {
  driver predict
  [ "${lines[0]}" = "k=0: 0,50,0" ]
  [ "${lines[1]}" = "k=1: 10,51.5,0" ]
  [ "${lines[2]}" = "k=2: 20,52.5,0" ]
  [ "${lines[3]}" = "k=0.5: 5,50.8125,0" ]
  [ "${lines[4]}" = "engine after 40 frames: 400,-280,0, left prediction: no" ]
  [ "${lines[5]}" = "0.6 elmos off: left prediction: yes" ]
}

@test "the event ring counts events written, wraps, and drops what does not fit in one frame" {
  driver events
  [ "${lines[0]}" = "frame 1, 3 events: written=3 reserved=3 lost=0" ]
  [ "${lines[1]}" = "frame 2, 0 events: written=3 reserved=3 lost=0" ]
  [ "${lines[2]}" = "frame 3, 2 events: written=5 reserved=5 lost=0" ]
  [ "${lines[3]}" = "record 0: frame=3 x=1" ]
  [ "${lines[4]}" = "record 1: frame=1 x=1" ]
  [ "${lines[6]}" = "record 3: frame=3 x=0" ]
  [ "${lines[7]}" = "frame 4, 6 events: written=9 reserved=9 lost=2" ]
  [ "${lines[8]}" = "record 0: frame=4 x=5" ]
}

@test "weapon types map to shot kinds" {
  driver kinds
  [ "${lines[0]}" = "Cannon=1 AircraftBomb=2 LaserCannon=3 EmgCannon=4 MissileLauncher=5 StarburstLauncher=6 TorpedoLauncher=7 Flame=8 DGun=9 BeamLaser=10 LightningCannon=11 Melee=13 Shield=13 " ]
}

@test "a weapon that damages no armour class is harmless (a walker's footstep), one that damages any is not" {
  driver harmless
  [ "${lines[0]}" = "harmless harmful harmless " ]
}

@test "piece records: identity is all zero, translations in sixteenths, angles in 65536ths of a turn" {
  driver quantise
  [ "${lines[0]}" = "identity: translation=0,0,0 rotation=0,0,0 flags=0" ]
  [ "${lines[1]}" = "moved: translation=24,-32,1601 rotation=0,0,0 flags=0" ]
  [ "${lines[2]}" = "turned: translation=0,0,0 rotation=16384,-32768,5215 flags=0" ]
}

@test "piece records: angles are wrapped to one turn" {
  driver quantise
  [ "${lines[3]}" = "whole turns: translation=0,0,0 rotation=16384,-7477,-32768 flags=0" ]
}

@test "piece records: hidden pieces and clamped translations are flagged" {
  driver quantise
  [ "${lines[4]}" = "hidden: translation=0,0,0 rotation=0,0,0 flags=1" ]
  [ "${lines[5]}" = "far: translation=0,-32767,32767 rotation=0,0,0 flags=2" ]
}

@test "the piece pool gives units room until it is full" {
  driver pool
  [ "${lines[0]}" = "add 1: room" ]
  [ "${lines[1]}" = "add 2: room" ]
  [ "${lines[2]}" = "add 3: full" ]
  [ "${lines[3]}" = "unit 1: sequence=2 frame=10 first=0 count=3 def=7" ]
  [ "${lines[4]}" = "unit 2: sequence=2 frame=10 first=3 count=4 def=8" ]
  [ "${lines[5]}" = "unit 3: sequence=2 frame=10 first=0 count=0 def=9" ]
}

@test "writing a unit's pieces bumps its sequence once, and only if something changed" {
  driver pool
  [ "${lines[6]}" = "unit 1: sequence=4 frame=11 first=0 count=3 def=7" ]
  [ "${lines[7]}" = "unit 1 piece 2: translation=0,0,0 rotation=0,16384,0 flags=0" ]
  [ "${lines[8]}" = "unit 2: sequence=2 frame=10 first=3 count=4 def=8" ]
}

@test "a removed unit's entry is emptied and its records are reused, reset, by the next unit" {
  driver pool
  [ "${lines[9]}" = "unit 1: sequence=6 frame=11 first=0 count=0 def=7" ]
  [ "${lines[10]}" = "in use 4" ]
  [ "${lines[11]}" = "add 0: room" ]
  [ "${lines[12]}" = "unit 0: sequence=2 frame=12 first=0 count=3 def=7" ]
  [ "${lines[13]}" = "unit 0 piece 2: translation=0,0,0 rotation=0,0,0 flags=0" ]
}

@test "the lighting record carries the map's sun and model light" {
  driver lighting
  [ "${lines[0]}" = "sun=0,0.6,0.8 exponent=100 ambient=0.4,0.4,0.5 diffuse=0.7,0.7,0.6 specular=0.5,0.5,0.5" ]
}

@test "frames alternate between the two slots, each with an even sequence when done" {
  driver frames
  [[ ${lines[0]} == "publishCount=1 slot=0 sequence=2 frame=10 units=2" ]]
  [[ ${lines[1]} == "publishCount=2 slot=1 sequence=2 frame=11 units=2" ]]
}

@test "a unit count above the slot's capacity is clamped" {
  driver frames
  [[ ${lines[2]} == "publishCount=3 slot=0 sequence=4 frame=12 units=8" ]]
}

@test "only a new, complete camera is read" {
  driver camera
  [ "${lines[0]}" = "nothing written: none" ]
  [ "${lines[1]}" = "odd sequence: none" ]
  [ "${lines[2]}" = "even sequence: read" ]
  [ "${lines[3]}" = "same sequence again: none" ]
}

@test "the echo carries the camera, the frame and the input sequence" {
  driver camera
  [ "${lines[4]}" = "echo: sequence=2 frame=42 input=2 position=100,200,300 fov=0.75" ]
}

@test "a table's sequence is odd while it changes and even after" {
  driver tables
  [ "${lines[0]}" = "unit defs: 3 records, sequence 1 while writing, 2 after" ]
  [ "${lines[1]}" = "teams: sequence 2, team 1 colour ff0000ff" ]
}

@test "only a new, complete playback request is read" {
  driver playback
  [ "${lines[0]}" = "nothing written: none" ]
  [ "${lines[1]}" = "odd sequence: none" ]
  [ "${lines[2]}" = "even sequence: read" ]
  [ "${lines[3]}" = "same sequence again: none" ]
  [ "${lines[4]}" = "request: sequence=2 speed=2 paused=1" ]
}

@test "the playback status is published with an even sequence" {
  driver playback
  [ "${lines[5]}" = "status: sequence=2 frame=99 speed=1.5 wanted=2 paused=1 request=2 epoch=3 epochPublish=4" ]
}

@test "a frame that does not follow the last one begins a seek epoch from its publish; events carry it" {
  driver epochs
  [ "${lines[0]}" = "before any frame: epoch=0" ]
  [ "${lines[1]}" = "frame 1: begins epoch=1 epochPublish=1 publishCount=1 event epoch=1" ]
  [ "${lines[3]}" = "frame 3: follows epoch=1 epochPublish=1 publishCount=3 event epoch=1" ]
  [ "${lines[4]}" = "frame 10: begins epoch=2 epochPublish=4 publishCount=4 event epoch=2" ]
  [ "${lines[5]}" = "frame 10: begins epoch=3 epochPublish=5 publishCount=5 event epoch=3" ]
  [ "${lines[6]}" = "frame 5: begins epoch=4 epochPublish=6 publishCount=6 event epoch=4" ]
  [ "${lines[7]}" = "frame 6: follows epoch=4 epochPublish=6 publishCount=7 event epoch=4" ]
}

@test "an asset request is read with its path, and data offsets are from the block's start" {
  driver asset
  [ "${lines[0]}" = "nothing written: none" ]
  [ "${lines[1]}" = "request: read sequence=2 path=maps/test.smf" ]
  [ "${lines[2]}" = "offset of block byte 100: 100" ]
}

@test "an answer's bytes may be freed once the renderer released its request" {
  driver asset
  [ "${lines[3]}" = "released before: no" ]
  [ "${lines[4]}" = "released after: yes" ]
}

@test "strings are NUL-padded and cut to fit their field" {
  driver strings
  [ "${lines[0]}" = "abcde: abcde whole" ]
  [ "${lines[1]}" = "abcdefgh: abcde cut" ]
}

@test "the block is byte for byte the fixture the TypeScript reader is tested on" {
  driver fixture "$BATS_TEST_TMPDIR/block.bin"
  cmp "$BATS_TEST_TMPDIR/block.bin" "$FIXTURES/render-interface/v13-block.bin"
}


@test "an orders answer holds several units' queues and rally orders in one pool" {
  driver orders
  [ "${lines[0]}" = "sequence=2 requestSequence=2 frame=1 count=3 records=117 poolOffset=1088 capacity=2048" ]
  [ "${lines[1]}" = "unit=1 status=1 first=0 written=3 count=3 rally=2/2" ]
  [ "${lines[2]}" = "unit=5 status=2 first=5 written=0 count=0 rally=0/0" ]
  [ "${lines[3]}" = "unit=2 status=1 first=5 written=112 count=200 rally=0/0" ]
}

@test "orders are answered at once, again every 10 frames, and no more after a request for none" {
  driver orders
  [ "${lines[4]}" = "none=0 first=1 early=0 again=1 stop=1 after=0 answers=3 count=0" ]
}

@test "rally orders get room first; the pool is shared among the units" {
  driver share
  [ "${lines[0]}" = "capacity=112 queue=3 rally=2: written=3 rally=2" ]
  [ "${lines[1]}" = "capacity=112 queue=200 rally=2: written=110 rally=2" ]
  [ "${lines[2]}" = "capacity=112 queue=200 rally=40: written=96 rally=16" ]
  [ "${lines[3]}" = "capacity=4 queue=10 rally=10: written=0 rally=4" ]
  [ "${lines[5]}" = "perUnit 1=112 18=112 64=32" ]
}
