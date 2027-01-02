# The render interface

The contract between the engine side and every renderer. Renderers consume only this; none reads engine objects or links engine code.

**State:** layout version 13 (the block, as recorded), read by the renderer (`renderer/ts/scene`) and the stream player; live version 18 (the locator, the command ring, the answer ring and the UI channel beside the block, for live play), read by the engine page. Not frozen: any change of the block's layout or meaning raises the layout version, any change of the locator or the live channels the live version ([render-interface.md](render-interface.md)). The layout is defined once, in `interface/src/definition/`: the tables below, the C++ struct header and the TypeScript offsets are generated from it (`npm --prefix interface run generate`; `scripts/check.sh` fails when one is not current), and the committed binary fixture named below cross-checks the C++ writer and the TypeScript reader.

**Not carried:** line of sight for more than one ally team at a time, ghosts of buildings destroyed out of sight, the weapon's piece a shot comes from, BAR's effect definitions (CEG), the map's emission texture, reclaim and resurrection progress, cloak, a unit's damage as an event.

Generated from `interface/src/definition/`: the tables in this file (between `generated` markers), `engine/render-interface/generated/RenderInterfaceLayout.h` (C++ structs with every size and offset `static_assert`ed), `engine/render-interface/generated/RenderInterfaceRegions.h` (where the regions lie), `engine/recorder/generated/RecorderRegions.h` (what a recording copies) and `renderer/ts/scene/src/reader/render-interface.generated.ts` (byte offsets, read through `layout.ts` and the stream's `block-layout.ts`). The cross-check is the fixture `tests/fixtures/render-interface/v13-block.bin`, written by the C++ writer (`tests/unit/render-interface.bats` checks it byte for byte, and on their own the quantisation, the piece pool, the projectile slots, the projectile table, the motion rule against the engine's ballistic steps, the event ring's wrapping and losses, the weapon types' kinds, orientations, fractions, the orientation cache and the feature table's writes and removals, icon types, the builder list and the ground record, the team states, the players, the view (unit flags, grid, radar errors) and the details answer, the team statistics, the game event log's rules (tiers, commanders, launches, a team and its ally team out, a full log) and customParams values, the seek epochs of frames that follow on and that do not, and the events' epoch, the terrain log (a rectangle's heights and record, clamping, a frame's bounding rectangle, wrapping), sound names resolved as the engine's sound system does, a sound item's values, a Sound event), read by the TypeScript reader's tests (`interface-reader.test.ts`: header, heightmap, the terrain log (a copy reads what was logged after it, a reader further behind than the log copies everything, a log being written is read later), frames with their piece and shot counts, unit records with orientation, health and build progress, camera, map, lighting, the four tables, playback, assets and their release, piece entries and records, projectile slots (changed, being written, above the end), events (in order, a reader that fell behind), feature slots (first read, only those named by events, all after lost events); `pieces.test.ts`: decoding the fixture's records; `block-copy.test.ts`: a dump keeps the pieces, the weapons, the projectiles, the events, the features, the icon types, the builders, the ground record and the terrain log; `interface-reader.test.ts`: team states, players, view, details; tech levels, commanders, nuclear weapons, team statistics, game events; the playback status's epoch and the publish of its first frame, a status being written, the same frame published again) and reproduced byte for byte by the test-only JavaScript writer (`tests/browser/pages/synthetic/block.test.mjs`).

## What it carries

One block of memory, written by the engine side after every simulation frame:

- a **header** (layout, dimensions, state, publish counter);
- the map's **heightmap**, the current heights: written whole when the block is created, then rewritten where the terrain changes, and a **terrain log** naming the rectangles rewritten (craters, ground levelled for buildings, terraforming, Lua);
- **two frame slots**, each holding one simulation frame: frame number and one record per unit (id, unit definition, team, position, orientation, health, build progress, created/destroyed/being-built flags);
- a **camera record in** (written by the renderer) and a **camera echo** (written by the engine side: the last camera it read);
- a **map description**, written once: water, height range, name, the map file's path;
- a **unit definition table** and a **team table**, indexed by id, each under its own sequence lock, rewritten when something in them changes;
- a **playback request** (renderer: wanted speed, paused) and **playback status** (engine side: frame, speed, paused, the last request applied; the seek epoch and the publish of its first frame: the time base renderers draw by);
- an **asset request** (renderer: a path in the engine's file system) and **asset response** (engine side: status, length and where the bytes are);
- a **lighting record**, written once: the sun's direction and the light colours the engine uses for models;
- a **piece directory** and a **piece pool**: every unit's pieces (translation and rotation relative to the parent piece, visibility), each unit under its own sequence lock, written only where something changed;
- a **weapon definition table**, a **projectile table** (the shots in flight, as keyframes of their motion) and an **event ring** (explosions, weapons fired, beams);
- a **feature definition table** and a **feature table** (wrecks, rocks, trees and the map's other objects, each in place under its own sequence; their changes announced in the event ring);
- an **icon type table** (how the game draws far units), the **builder list** (who builds, repairs or reclaims what, each frame) and a **ground record** (the map's ground textures, its specular texture among them, and light);
- a **team state table** (resources, unit count, dead), a **player table** (names, status, cpu, ping), a **view request** and **view** (one ally team's line of sight: per-unit flags, a grid, radar position errors) a **details request** and **details** answer (one unit's health, experience, resources, names, command queue and a factory's rally orders) and an **orders request** and **orders** answer (up to 64 units' queues and rally orders as of one frame);
- a **team statistics table** (each team's running totals: resources, damage dealt and received, units produced, died and killed) and a **game event log** (commanders destroyed, first tier 2 and tier 3 units, nuclear launches, teams out, ally teams eliminated), what the playback bar's graphs and markers show.
- a **sound item table** (every sound an event can name: its file and how it plays) and **Sound events** in the event ring (weapon fire, explosions, BAR's unit sound effects: what to play, where, how loud).

## Conventions

- Little-endian. All fields are 4 bytes (`u32`, `i32`, `f32`), so every field is 4-byte aligned and a 32-bit typed array indexes all of them. The block's start is 64-byte aligned.
- **Offsets are bytes from the start of the block.** No field holds an absolute address, so a copy of the block (in another module's memory, in a file) reads the same way. The only absolute address is the locator's (below).
- World coordinates are the engine's: elmos, `y` up, `x` east, `z` south; the map spans `[0, (w-1)·s] × [0, (h-1)·s]` for heightmap size `w × h` and square size `s` (8).
- Heading: radians, engine convention: a unit with heading `h` faces `(sin h, 0, cos h)`. (The engine's 16-bit heading times `π/32768`; range `[-π, π)`.) Units and features carry a full orientation (below); a heading is its yaw.
- **Orientation**: a unit quaternion `(x, y, z, w)` (a Hamilton quaternion rotating `v` as `q v q*`) of the rotation that takes model space to the world: model `+x` onto the engine's `−rightdir`, `+y` onto `updir`, `+z` onto `frontdir` (the columns of the engine's `CSolidObject::ComposeMatrix`). Stored as four `i16`, each component times `ORIENTATION_SCALE` = 32767, rounded, with `w ≥ 0`; read as words, `x | y << 16` then `z | w << 16` (signed halves). An upright object with heading `h` is `(0, sin(h/2), 0, cos(h/2))`. The engine's direction vectors are not exactly orthonormal; the quaternion is computed from them (Shepperd's method) and normalised before it is quantised (precision about 6·10⁻⁵ rad).
- **Fractions** (health, build progress): `u16`, the value clamped to `[0, 1]` times `FRACTION_SCALE` = 65535, rounded.
- Sizes are fixed when the block is created (at the first simulation frame) and never change; the block never moves.

## Finding the block: the locator

In the wasm build the engine module exports `bar_render_interface()`, which returns the address of a 32-byte **locator** in the engine's linear memory (static data; it never moves):

<!-- generated: Locator (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | magic | `0x46495242` (`MAGIC`) |
| 4 | u32 | version | the live version (`LIVE_VERSION`) |
| 8 | u64 | blockAddress | address of the block in linear memory; 0 until the block is complete and `Running`, then constant |
| 16 | u32 | blockBytes | size of the block |
| 20 | | reserved | |
| 24 | u64 | commandsAddress | address of the command ring (`CommandRing`) beside the block |
| 32 | u64 | answersAddress | address of the answer ring (`AnswerRing`) beside the block |
| 40 | u64 | uiAddress | address of the UI channel (`UiChannel`) beside the block |
<!-- end generated -->

The page's worker calls the export once and passes the number, with the engine's `WebAssembly.Memory`, to whoever reads (the renderer: the page's main thread). A native build would expose the same locator to a dump writer. The locator carries the live version, not the layout version: it and the command ring are never recorded, so they change without making recordings again.

The locator stays at the same address across games in one process. The block stays readable after a game's end, a quit included, until the process has loaded another game (a reload, which the page never does): then the old block is freed and the locator's addresses are zero until the new game's block is there. Stop readers before a reload, then wait for a nonzero `blockAddress` and read all addresses again.

## Header (256 bytes at offset 0)

<!-- generated: Header (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | magic | `0x46495242` (`MAGIC`) |
| 4 | u32 | version | the block's layout version (`LAYOUT_VERSION`) |
| 8 | u32 | headerBytes | 256 |
| 12 | u32 | blockBytes | total size |
| 16 | u32 | state | `State`: 0 `Empty`, 1 `Running` (heightmap written; frames being published). Written last, with release order |
| 20 | u32 | maxUnits | unit ids are `< maxUnits` (the engine's `MaxUnits()`, 32,000 for cbb8) |
| 24 | u32 | unitRecordBytes | 32 |
| 28 | u32 | frameSlotCount | 2 |
| 32 | u32 | frameSlotOffset | offset of slot 0 |
| 36 | u32 | frameSlotBytes | stride between slots |
| 40 | u32 | frameSlotCapacity | unit records one slot can hold: `2 · maxUnits` (all units plus those removed this frame) |
| 44 | u32 | publishCount | frames published so far; the latest complete frame is in slot `(publishCount − 1) mod frameSlotCount` |
| 48 | u32 | heightmapOffset | `f32[heightmapHeight][heightmapWidth]`, rows along z, vertex `(i, j)` at `(i·s, height, j·s)`; the current heights, rewritten where the terrain log says |
| 52 | u32 | heightmapWidth | vertices along x (`mapx + 1`) |
| 56 | u32 | heightmapHeight | vertices along z (`mapy + 1`) |
| 60 | f32 | squareSize | `s`, world units between vertices (8) |
| 64 | u32 | cameraInOffset | the renderer's camera record |
| 68 | u32 | cameraEchoOffset | the engine side's echo |
| 72 | u32 | mapInfoOffset | map description, 256 bytes |
| 76 | u32 | unitDefsOffset | unit definition table |
| 80 | u32 | teamsOffset | team table |
| 84 | u32 | playbackInOffset | playback request, written by the renderer |
| 88 | u32 | playbackStatusOffset | playback status, written by the engine side |
| 92 | u32 | assetRequestOffset | asset request, written by the renderer |
| 96 | u32 | assetResponseOffset | asset response, written by the engine side |
| 100 | u32 | lightingOffset | lighting record, 64 bytes |
| 104 | u32 | pieceDirectoryOffset | piece directory: `maxUnits` entries of 16 bytes, entry `i` for unit id `i` |
| 108 | u32 | piecePoolOffset | piece pool: `piecePoolCapacity` records of `pieceRecordBytes` |
| 112 | u32 | piecePoolCapacity | records the pool holds (the engine side: 8 per possible unit) |
| 116 | u32 | pieceRecordBytes | 16 |
| 120 | u32 | weaponDefsOffset | weapon definition table |
| 124 | u32 | projectilesOffset | projectile table |
| 128 | u32 | eventsOffset | event ring |
| 132 | u32 | featureDefsOffset | feature definition table |
| 136 | u32 | featuresOffset | feature table |
| 140 | u32 | iconTypesOffset | icon type table |
| 144 | u32 | buildersOffset | builder list |
| 148 | u32 | groundOffset | ground record, 1,152 bytes |
| 152 | u32 | teamStatesOffset | team state table |
| 156 | u32 | playersOffset | player table |
| 160 | u32 | viewRequestOffset | view request, 32 bytes, written by the renderer |
| 164 | u32 | viewOffset | view: status, grid and radar errors, written by the engine side |
| 168 | u32 | detailsRequestOffset | details request, 32 bytes, written by the renderer |
| 172 | u32 | detailsOffset | details answer, 4,096 bytes, written by the engine side |
| 176 | u32 | teamStatisticsOffset | team statistics table |
| 180 | u32 | gameEventsOffset | game event log |
| 184 | u32 | soundItemsOffset | sound item table |
| 188 | u32 | waterOffset | the map's water record, 128 bytes |
| 192 | u32 | ordersRequestOffset | orders request, 288 bytes, written by the renderer |
| 196 | u32 | ordersOffset | orders answer, written by the engine side |
| 200 | u32 | terrainOffset | the terrain log: the heightmap's rectangles rewritten since the start |
| 204–255 | | reserved | |
<!-- end generated -->

## Regions

The regions follow the header in this order, each where the one before it ends, moved up to the next multiple of `REGION_ALIGNMENT` (64) unless it is packed; their sizes follow from the block's dimensions (`Dimensions`, chosen when the block is made). The placement is not part of the contract: readers use the header's offsets. The view's three parts are placed the same way; the view's status holds their offsets from its start. The last column says how a recording copies a region; the recorder copies the header, the heightmap and the terrain log, the frame slots, the pieces, the projectiles, the events and the features by rules of their own, and records what answers would hold as tracks instead of the answers ([recorded-stream.md](recorded-stream.md)).

<!-- generated: regions (interface/src/definition; do not edit) -->
| Region | Header field | Bytes | Aligned | In a recording |
| --- | --- | --- | --- | --- |
| cameraIn | `cameraInOffset` | CameraRecord | no | |
| cameraEcho | `cameraEchoOffset` | CameraRecord | no | |
| playbackIn | `playbackInOffset` | PlaybackRequest | no | |
| playbackStatus | `playbackStatusOffset` | PlaybackStatus | no | |
| assetRequest | `assetRequestOffset` | AssetRequest | no | |
| assetResponse | `assetResponseOffset` | AssetResponse | no | |
| mapInfo | `mapInfoOffset` | MapInfoRecord | yes | in the first frame |
| lighting | `lightingOffset` | LightingRecord | yes | in the first frame |
| heightmap | `heightmapOffset` | heightmapWidth × heightmapHeight × f32 | yes | |
| unitDefs | `unitDefsOffset` | TableHeader + unitDefCount × UnitDefRecord | yes | a table: whole in the first frame and when its sequence changes |
| teams | `teamsOffset` | TableHeader + teamCount × TeamRecord | yes | a table: whole in the first frame and when its sequence changes |
| frameSlot | `frameSlotOffset` | FRAME_SLOTS × (FrameSlotHeader + SLOT_RECORDS_PER_UNIT × maxUnits × UnitRecord), each aligned | yes | |
| pieceDirectory | `pieceDirectoryOffset` | maxUnits × PieceDirectoryEntry | yes | |
| piecePool | `piecePoolOffset` | pieceCapacity × PieceRecord | yes | |
| weaponDefs | `weaponDefsOffset` | TableHeader + weaponDefCount × WeaponDefRecord | yes | a table: whole in the first frame and when its sequence changes |
| projectiles | `projectilesOffset` | ProjectileTableHeader + projectileCapacity × ProjectileRecord | yes | |
| events | `eventsOffset` | EventRingHeader + eventCapacity × EventRecord | yes | |
| featureDefs | `featureDefsOffset` | TableHeader + featureDefCount × FeatureDefRecord | yes | a table: whole in the first frame and when its sequence changes |
| features | `featuresOffset` | FeatureTableHeader + featureCapacity × FeatureRecord | yes | |
| iconTypes | `iconTypesOffset` | TableHeader + iconTypeCount × IconTypeRecord | yes | a table: whole in the first frame and when its sequence changes |
| builders | `buildersOffset` | BuilderListHeader + builderCapacity × BuilderRecord | yes | whole when its sequence changes |
| ground | `groundOffset` | GroundRecord | yes | in the first frame |
| teamStates | `teamStatesOffset` | TeamStateHeader + teamCount × TeamStateRecord | yes | whole when its sequence changes |
| players | `playersOffset` | TableHeader + playerCount × PlayerRecord | yes | whole when its sequence changes |
| viewRequest | `viewRequestOffset` | ViewRequest | yes | |
| view | `viewOffset` | ViewStatus | yes | in the first frame |
| viewUnitFlags | | ViewPartHeader + maxUnits × u8 | no | |
| viewGrid | | ViewPartHeader + gridWidth × gridHeight × u8 | yes | |
| viewRadar | | ViewPartHeader + maxUnits × RadarErrorRecord | yes | |
| detailsRequest | `detailsRequestOffset` | DetailsRequest | yes | |
| details | `detailsOffset` | DetailsAnswer | yes | |
| teamStatistics | `teamStatisticsOffset` | TeamStatisticsHeader + teamCount × TeamStatisticsRecord | yes | whole when its sequence changes |
| gameEvents | `gameEventsOffset` | GameEventLogHeader + gameEventCapacity × GameEventRecord | yes | whole when its sequence changes |
| soundItems | `soundItemsOffset` | TableHeader + soundItemCount × SoundItemRecord | yes | a table: whole in the first frame and when its sequence changes |
| water | `waterOffset` | WaterRecord | yes | in the first frame |
| ordersRequest | `ordersRequestOffset` | OrdersRequest | yes | |
| orders | `ordersOffset` | OrdersAnswer | yes | |
| terrain | `terrainOffset` | TerrainLogHeader + terrainChangeCapacity × TerrainChangeRecord | yes | |
<!-- end generated -->

## Frame slot (32-byte header, then records)

<!-- generated: FrameSlotHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while the engine side writes this slot, even when complete |
| 4 | i32 | frame | simulation frame number |
| 8 | u32 | unitCount | records that follow (`≤ frameSlotCapacity`) |
| 12 | u32 | recordsOffset | from the start of the slot (32) |
| 16 | u32 | piecesWritten | piece records the engine side wrote for this frame (statistics) |
| 20 | u32 | pieceUnitsWritten | piece directory entries it wrote for this frame (units whose pieces changed, appeared or were emptied) |
| 24 | u32 | eventsEnd | the event ring's `written` once this frame's events were written: events below it are from this frame or earlier |
| 28 | u32 | projectilesWritten | projectile slots the engine side wrote for this frame (new, corrected or emptied; statistics) |
<!-- end generated -->

## Unit record (32 bytes)

<!-- generated: UnitRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | unit id, `< maxUnits` |
| 4 | u16 | unitDefId | unit definition id (the engine's `UnitDefs` index) |
| 6 | u8 | team | team number |
| 7 | u8 | flags | bit 0 `CREATED`: first record of this unit; bit 1 `DESTROYED`: last record (the unit is gone from the next frame); bit 2 `BEING_BUILT`: the unit is under construction (the engine's `beingBuilt`); bit 3 `STUNNED`: paralysed: its paralysis damage is above its maximum health (not a unit that is only carried by a transport, which the engine stuns too); bit 4 `CLOAKED`: the unit is cloaked (the engine's `isCloaked`) |
| 8 | f32 ×3 | x, y, z | position of the unit's base (y up) |
| 20 | i16 ×4 | orientation | quaternion x, y, z, w in 1/`ORIENTATION_SCALE` (32767) |
| 28 | u16 | health | `health / maxHealth`, clamped to 0..1, in 1/`FRACTION_SCALE` (65535; a dying unit has 0) |
| 30 | u16 | buildProgress | the engine's `buildProgress` (0..1) in 1/`FRACTION_SCALE` while `BEING_BUILT`; 65535 for a finished unit |
<!-- end generated -->

Read as 32-bit words: word 1 is `unitDefId | team << 16 | flags << 24`; words 5 and 6 the orientation (`x | y << 16`, `z | w << 16`, signed halves); word 7 `health | buildProgress << 16`.

All three are plain reads of the unit's fields (`rightdir`, `updir`, `frontdir`, `health`, `maxHealth`, `buildProgress`); the engine side keeps each unit's last direction vectors and quaternion and converts again only when they changed. Aircraft bank and pitch in their direction vectors, ground units follow the terrain's slope by them, so both are carried; drawing them is the renderer's (the renderer interpolates the quaternion between frames, the short way round).

Records list every live unit (including dying units still playing their death sequence), in the engine's order, followed by the units deleted since the previous frame (flag `DESTROYED`, last known position). `CREATED` is set on a unit's first record. A unit created and deleted between two frames appears once, with both flags. The flags are exact for a reader that sees every frame; a reader that skips frames (the renderer reads at display rate) must compare ids between the frames it saw, and may never see a short-lived unit at all.

## Camera records (64 bytes each)

<!-- generated: CameraRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written, even when complete; starts at 0 (nothing written) |
| 4 | i32 | frame | echo only: simulation frame at which the engine side read it |
| 8 | f32 ×3 | position | eye, world units |
| 20 | f32 ×3 | target | point looked at |
| 32 | f32 | fovY | vertical field of view, radians |
| 36 | u32 | inputSequence | echo only: the input record's sequence it copies |
| 40–63 | | reserved | |
<!-- end generated -->

The renderer is the single writer of the input record; the engine side the single writer of the echo. The engine side only reads, echoes and logs the camera (`[RenderInterface] frame F camera #n ...`, at most once per 10 s of game time); nothing in the engine uses it yet.

## Pieces : directory and pool

Units are animated by their scripts moving the pieces of their model (turrets turn, legs walk, wind turbines spin). The engine side publishes, for every unit, each piece's place relative to its parent piece as the script set it: a translation, three Euler angles and whether the script hid the piece. Nothing is derived from the engine's model-space matrices (which the engine updates lazily; reading them would update synced state at a different time): the values are plain reads of `LocalModelPiece::pos`, `rot` and `scriptSetVisible`.

**Piece order** is the model's: depth first, root first, children in the order the model file lists them (the engine's `LocalModel::pieces`, which is what an S3O reader produces walking the piece tree from the root). Record `i` of a unit is piece `i` of its definition's model; the entry's `pieceCount` equals the model's piece count.

**Directory entry (16 bytes, one per unit id):**

<!-- generated: PieceDirectoryEntry (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while the entry or the unit's records are being written; even otherwise; changes with every write; 0: never written |
| 4 | i32 | frame | the simulation frame the records are from |
| 8 | u32 | firstRecord | index of the unit's first record in the pool |
| 12 | u16 | pieceCount | records (the model's pieces, depth first, root first; 0: none, e.g. the unit is gone or the pool was full) |
| 14 | u16 | unitDefId | the unit's definition, so that a reused id is told apart |
<!-- end generated -->

Read as words: word 3 is `pieceCount | unitDefId << 16`.

**Piece record (16 bytes):**

<!-- generated: PieceRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | i16 ×3 | translation | x, y, z relative to the parent piece, in `PIECE_TRANSLATION_STEP` (1/16 elmo; range ±2048 elmos; outside it the value is clamped and `CLAMPED` set) |
| 6 | i16 ×3 | rotation | Euler angles x, y, z in `PIECE_ANGLE_STEP` (1/65536 of a turn), wrapped to one turn |
| 12 | u32 | flags | bit 0 `HIDDEN`: the unit's script hid this piece; bit 1 `CLAMPED`: the translation was outside the record's range |
<!-- end generated -->

Read as words: word 0 `tx | ty << 16`, word 1 `tz | rx << 16`, word 2 `ry | rz << 16` (signed halves), word 3 flags. All zero is a piece at its parent's origin, unrotated and visible. Quantisation: `round(value / step)`, halves rounded up; angles also wrapped (two's complement of the low 16 bits). COB scripts move in 1/65536 of an elmo and turn in 1/65536 of a turn, so angles from COB scripts are exact; translations lose less than 1/32 elmo.

**From a record to a transform** (the engine's `S3DModelPiece::ComposeTransform` for an S3O piece): the piece's transform relative to its parent is translation `t` then rotation `q`, with `q = CQuaternion::FromEulerYPR(r)` for the record's angles `r` (radians; the engine writes it as `FromEulerYPRNeg(−r)`, the same rotation): with half angles `p = r.x / 2`, `y = r.y / 2`, `z = r.z / 2`,

    q.x = cos z · cos y · sin p + cos p · sin z · sin y
    q.y = cos p · cos z · sin y − cos y · sin p · sin z
    q.z = cos p · cos y · sin z − cos z · sin p · sin y
    q.w = cos p · cos z · cos y + sin p · sin z · sin y

(a Hamilton quaternion rotating `v` as `q v q*`; for an angle about one axis it is a rotation by that angle about that axis). (`FromEulerYPR(−r)` would mirror every script angle: turrets would point away from their target; checked against the engine's own piece transforms.) A piece's model-space transform is its parent's composed with its own: rotation `parent.q · q`, translation `parent.t + parent.q · t` (the engine's `Transform::operator*`). The model's vertices are in their piece's space. The unit's model space is then placed in the world by the unit record (position and orientation). The rest pose (no record yet) is each piece at its offset from its parent as the model file gives it, unrotated.

**Not carried:** piece scaling (Lua's `SetPieceScale`; BAR's S3O pieces have scale 1), the baked transforms of non-S3O models (none in BAR), and the matrix Lua can fix with `Spring.SetUnitPieceMatrix` (the piece then keeps the values the script last set; such pieces are counted, as `blocked`, in the engine side's log). The engine's own renderer skips interpolation for a piece moved "now"; that flag is not carried (the renderer interpolates every piece).

**Writing (engine side, in `GameFramePost`, before the frame's slot is published):** units deleted since the last frame have their entry emptied (`pieceCount` 0, a new sequence) and their records freed; a unit seen for the first time gets `pieceCount` records (all zero, under a new sequence). Then, for every live unit, each piece is compared bit for bit with what it was when last quantised; a piece that differs is quantised again, and if its record differs it is written. All of a unit's changed records are written under one bump of its sequence, which also sets `frame`. Units whose pieces did not change are not touched: an idle unit costs nothing in the block. Records are reused only after their old unit's entry has a new sequence.

**Reading, and catching up after missed frames:** the sequence is the unit's generation. A reader keeps, per unit id, the sequence it last applied. When it sees a frame (any frame, after any number it missed), for each unit it draws: `s1 = load(entry.sequence)`; if `s1` is odd, or equal to the one it has, nothing to do; otherwise copy `pieceCount` records from `firstRecord`, then `s2 = load(entry.sequence)`; if `s2 ≠ s1` discard and try next time; else apply the copy and keep `s1`. A reader that missed frames, or starts mid-game, gets every unit's current pieces this way: there is no delta stream to replay and no keyframe to wait for. The cost is that a reader cannot see a piece's intermediate values between the frames it read (the renderer interpolates from what it saw last). Because pieces are written before the frame's slot is published, after reading frame `F` the pool holds pieces from frame `F` or later (later if the writer published again meanwhile; `entry.frame` tells which).

**Size.** 16 bytes per changed piece plus 16 per unit written, in place; nothing for idle units. A copying renderer copies only the entries whose sequence changed (it reads all live units' sequences, 4 bytes each, to know which).

## Shots : weapon definitions, projectiles and events

A battle is drawn from three things: what each weapon's shots look like (a table, written once), where the shots in flight are (the projectile table, written in place), and what happened at an instant (the event ring: explosions, weapons fired, beams). Everything comes from plain reads of the engine's projectile and weapon definition fields and from the event client's call-ins `ProjectileCreated`, `ProjectileDestroyed` and `Explosion` (the latter returns false: it never suppresses anything). Only synced projectiles are carried (weapon shots and the pieces dying units throw; not the engine's purely visual particles).

**Kinds of shot** (`ShotKind`, a byte, from the weapon definition's `weaponType`): 0 none, 1 cannon (`Cannon`), 2 bomb (`AircraftBomb`), 3 laser (`LaserCannon`), 4 EMG (`EmgCannon`), 5 missile (`MissileLauncher`), 6 starburst (`StarburstLauncher`), 7 torpedo (`TorpedoLauncher`), 8 flame (`Flame`), 9 fireball (`DGun`), 10 beam (`BeamLaser`), 11 lightning (`LightningCannon`), 12 debris (a piece thrown off a dying unit: no weapon definition), 13 other (any other type, e.g. `Melee`, `Shield`, and non-weapon synced projectiles such as flares).

### Weapon definition table 

A table like the unit definitions' (16-byte header with `sequence`, `count`, `recordBytes` 64, `recordsOffset` 16), record `i` for weapon definition id `i`, written once before the block's state becomes `Running`.

<!-- generated: WeaponDefRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | the engine's weapon definition id |
| 4 | u32 | flags | bit 0 `PRESENT`; bit 1 `HARMLESS`: its explosions damage nothing (every armour class 0), e.g. a walker's footstep that its script detonates: an effect, not a hit; bit 2 `NUCLEAR`: the definition's `customParams.nuclear` is `1` or `true` (BAR's nuclear and tactical nuclear missiles); bit 3 `MODEL`: the definition names a model (`model`): its projectiles are drawn as that model, in its rest pose; bit 4 `PARALYSER`: it paralyses and does no other damage (the definition's `paralyzer`); bit 31 `TRUNCATED`: a string was cut |
| 8 | u32 | kind | `ShotKind` |
| 12 | u32 | colour | the definition's `rgbColor`, `r \| g << 8 \| b << 16 \| a << 24` (alpha 255) |
| 16 | f32 | size | the definition's `size` (the engine's projectile sprite size) |
| 20 | f32 | thickness | beams and lasers: the line's thickness |
| 24 | f32 | areaOfEffect | the damage radius of its explosion (the definition's `areaOfEffect` / 2) |
| 28 | f32 | range | the definition's range |
| 32 | char[32] | name | e.g. `armpw_emg` |
| 64 | char[96] | model | (`MODEL`) the model file name as the definition gives it (`cormissile.s3o`; the engine looks under `objects3d/` first). Its projectiles are drawn as it, oriented along their velocity (`CProjectile::GetTransformMatrix`: model z along the motion, missiles moved forward by 0.9 of the model's radius), with no spin |
| 160 | f32 | damage | the highest of its damages to the armour classes; a paralyser's paralysis |
| 164–191 | | reserved | |
<!-- end generated -->

### Projectile table 

A 32-byte header, then `capacity` slots of 64 bytes:

<!-- generated: ProjectileTableHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | slotsInUse | 1 + the highest slot holding a projectile (0: none). Written last each frame, with release order |
| 4 | u32 | capacity | slots (the engine side: 16,384) |
| 8 | u32 | recordBytes | 64 |
| 12 | u32 | recordsOffset | from the table's start (32) |
| 16 | u32 | liveCount | projectiles in the table |
| 20 | u32 | noRoom | projectiles never published because the table was full (cumulative) |
| 24–31 | | reserved | |
<!-- end generated -->

**Projectile record (64 bytes):**

<!-- generated: ProjectileRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written; changes with every write; 0: never written |
| 4 | i32 | frame | the keyframe's simulation frame: `position` is where the projectile was at the end of it |
| 8 | u32 | id | the engine's projectile id |
| 12 | u8 | kind | `ShotKind`; 0 in an emptied slot |
| 13 | u8 | team | `NO_TEAM` (255): none |
| 14 | u16 | weaponDefId | `NO_WEAPON` (65535): none (debris) |
| 16 | f32 ×3 | position | elmos |
| 28 | f32 ×3 | velocity | elmos per frame |
| 40 | f32 ×3 | acceleration | elmos per frame, per frame |
| 52 | u32 | ownerId | the unit that fired it; `NO_UNIT`: none |
| 56 | i32 | createdFrame | the frame it was first published at (do not draw it before) |
| 60 | u32 | flags | bit 0 `LIVE`: the slot holds a projectile; bit 1 `CORRECTED`: this keyframe replaces an earlier one (the path left the prediction) |
<!-- end generated -->

Read as words: word 3 is `kind | team << 8 | weaponDefId << 16`.

**The motion rule.** At time `t` in simulation frames (fractional between frames), with `k = t − frame`:

    position(t) = position + k · velocity + acceleration · k (k + 1) / 2

This is exact at whole `k` for a projectile whose speed changes by `acceleration` before every move, which is how the engine moves a shell (`CProjectile::Update`: speed += gravity, then position += speed); for one that moves before it accelerates (flames, fireballs) the engine side writes `velocity` one step back, so the same rule holds. Between whole frames it is the parabola through those points, so a renderer interpolates without anything more.

**Writing (engine side, in `GameFramePost`, before the frame's slot is published):** the slots of projectiles destroyed since the last frame are emptied (`kind` 0, `flags` 0, a new sequence) and freed; projectiles created since then get the lowest free slots, with a first keyframe from their own speed and the gravity the engine applies to their kind (shells, bombs, debris: the map's gravity; fireballs: gravity if the definition says so; others: none). The engine announces a projectile from inside its base class's constructor, before the derived class has set its own fields, so a new projectile is only remembered then and read after the frame. Then every live projectile's position (a plain read) is compared with its keyframe's prediction; if it is more than `PROJECTILE_TOLERANCE` = 0.5 elmo off, a new keyframe is written: the position now, the last frame's step as velocity, the change between the last two steps as acceleration (`CORRECTED`). Shells, laser bolts, EMG pulses and bombs follow their first keyframe until they hit (no further writes); missiles, torpedoes and starbursts, which steer, are rewritten whenever their path bends by more than the tolerance; debris (which the engine slows by 0.3 % a frame) every few frames. Projectiles that hit within the frame they were created in never reach the table (their explosion is still an event).

**Reading, and catching up after missed frames:** as with pieces, the sequence is the slot's generation. A reader keeps, per slot, the sequence it last copied; for slots below `slotsInUse` it copies a slot whose sequence is even and different (and checks it again afterwards; if it changed, it tries next time), and treats slots it had as live above `slotsInUse` as emptied. Then it draws every live slot by the motion rule at the time it draws. A reader that missed frames, or starts mid-game, gets every projectile's current keyframe this way: there is nothing to replay. It may see a projectile up to one frame after it is gone (the slot is emptied in the next frame's publication), and never sees one that lived less than a frame.

**Size.** 64 bytes per new projectile, per correction and per emptied slot, written in place; nothing for a shot flying as predicted.

### Event ring 

A 32-byte header, then `capacity` records of 48 bytes (a power of two; the engine side: 65,536):

<!-- generated: EventRingHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | written | events published so far; event `n` is in record `n mod capacity`. Written last each frame, with release order |
| 4 | u32 | reserved | events published or being written (`≥ written`): raised before any record is written |
| 8 | u32 | capacity | records in the ring (a power of two; the engine side: 65,536) |
| 12 | u32 | recordBytes | 48 |
| 16 | u32 | recordsOffset | from the ring's start (32) |
| 20 | u32 | lost | events never written because one frame had more than `capacity` (cumulative) |
| 24–31 | | reservedWords | |
<!-- end generated -->

**Event record (48 bytes):**

<!-- generated: EventRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | i32 | frame | the simulation frame it happened in |
| 4 | u8 | type | `EventType` |
| 5 | u8 | kind | `ShotKind` of the weapon (debris: 12; beams 10 or 11); Sound: the `SoundChannel` |
| 6 | u16 | weaponDefId | the weapon (`NO_WEAPON`: a piece's explosion); Feature: the feature's definition; Sound: the sound id |
| 8 | f32 ×3 | position | Explosion: the centre; WeaponFired: where the shot left (the muzzle); Beam: the line's start; Feature: its position; Sound: where it plays (with `Positioned`) |
| 20 | f32 ×3 | vector | WeaponFired: the shot's velocity (elmos per frame); Beam: the line's end; else 0 |
| 32 | f32 | radius | Explosion: the damage radius (the engine's `damageAreaOfEffect`); Beam: the weapon's thickness; Sound: the volume; else 0 |
| 36 | u32 | unitId | Explosion: the owner; WeaponFired, Beam: the unit firing; Feature: the feature id; Sound: its source; `NO_UNIT`: none |
| 40 | u8 | team | the unit's team (the feature's); `NO_TEAM`: none |
| 41 | u8 | flags | Explosion: `ExplosionEventFlags`; Feature: `FeatureEventFlags`; Sound: `SoundEventFlags`; else 0 |
| 42 | u16 | duration | Beam: frames the line is shown (the projectile's time to live, at least 1); else 0 |
| 44 | u32 | epoch | the seek epoch it was published in (the playback status's `epoch` then) |
<!-- end generated -->

Read as words: word 1 is `type | kind << 8 | weaponDefId << 16`, word 10 is `team | flags << 8 | duration << 16`.

**Feature (4)**: a feature slot was written (see "Features"). `frame` the frame it was written in, `kind` 0, `weaponDefId` the feature's definition, `position` its position, `unitId` the **feature id** (its slot), `team` its team, `flags` bit 0 `CREATED` (the slot became live), bit 1 `REMOVED` (the slot was emptied), neither for a feature that moved or turned; the rest 0.

- **Explosions** are the engine's `Explosion` call-in, before damage is applied: every weapon impact, every unit's death explosion, pieces' explosions.
- **WeaponFired** is one event per shot that creates a projectile: projectiles one weapon creates one after the other in the same frame (a shotgun's pellets) are one event. The engine has no call-in for firing; this is the projectile's creation, with its start position. Which piece of the unit it leaves from is not carried.
- **Beams** (beam lasers, lightning) are instantaneous lines. Their projectile exists for a few frames only to be drawn; it becomes this one event at once and is not in the projectile table. A beam is its own WeaponFired (there is no separate one).

**Writing:** once per frame, in `GameFramePost` after the projectile table: `reserved = written + n` (with a release fence), then the `n` records, then `written = written + n` (release). The frame slot published afterwards has `eventsEnd = written`.

**Reading, and catching up after missed frames:** a reader keeps `next`, the count it has read up to. It loads `written` (acquire), copies events `[max(next, written − capacity), written)`, then loads `reserved`: events below `reserved − capacity` may have been overwritten while it copied and are discarded. Events it never got to are lost to it (and it knows how many: the gap). With 65,536 records a reader would have to fall behind by more than the events of many seconds of the largest battle before that happens; a renderer that skipped frames simply gets all their events at once and draws each by its own `frame` (an explosion that started 5 frames before the time drawn is drawn 5 frames into its flash). A reader starting mid-game may take what the ring still holds and ignore what is too old to draw.

## Features : definitions and the feature table

Features are the map's objects (rocks, trees, other props) and what units leave behind (wrecks, heaps). The engine side reads them only: their fields (`def`, `team`, `pos`, `rightdir`, `updir`, `frontdir`, `model`) and the event client's call-ins `FeatureCreated`, `FeatureMoved` (the engine raises it when physics or Lua moves a feature) and `FeatureDestroyed`, which only remember the feature's id.

### Feature definition table 

A table like the unit definitions' (16-byte header with `sequence`, `count`, `recordBytes` 256, `recordsOffset` 16), record `i` for feature definition id `i` (the engine's `FeatureDefHandler` index; id 0 is not a definition, its flags are 0). Laid out like a unit definition record:

<!-- generated: FeatureDefRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | the engine's feature definition id |
| 4 | u32 | flags | bit 0 `PRESENT`; bit 1 `MODEL_KNOWN`: height, radius and textures are filled in (model loaded); bit 2 `TREE`: the engine draws it as one of its own tree types, without a model (`drawType ≥ 1`); bit 3 `NOT_DRAWN`: the engine draws nothing for it (`drawType` −1); bit 31 `TRUNCATED`: a string was cut |
| 8 | f32 | footprintX | world units along x |
| 12 | f32 | footprintZ | world units along z |
| 16 | f32 | height | the model's height (`MODEL_KNOWN`) |
| 20 | f32 | radius | the model's radius (`MODEL_KNOWN`) |
| 24 | u32 | treeType | `TREE`: the engine's tree type (`drawType − 1`) |
| 28 | | reserved | |
| 32 | char[32] | name | e.g. `armpw_dead`, `treetype3` |
| 64 | char[96] | model | the model file name as the definition gives it (empty for engine trees) |
| 160 | char[48] ×2 | textures | the model's two texture names (`MODEL_KNOWN`) |
<!-- end generated -->

The engine loads a feature definition's model when its first feature is created; the map's features exist before the block, so their definitions are complete from the start. A definition whose first feature appears later (a wreck) gets `MODEL_KNOWN` and its fields in the same frame its feature's slot is first written, before the frame is published.

### Feature table 

A 32-byte header, then `capacity` slots of 32 bytes, slot `i` for feature id `i`:

<!-- generated: FeatureTableHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | capacity | slots; feature ids are below it (the engine's `MAX_FEATURES`, 32,000) |
| 4 | u32 | recordBytes | 32 |
| 8 | u32 | recordsOffset | from the table's start (32) |
| 12 | u32 | liveCount | features in the table |
| 16 | u32 | writes | slot writes so far: it changes whenever a slot does. Written last each frame, with release order |
| 20–31 | | reserved | |
<!-- end generated -->

**Feature record (32 bytes):**

<!-- generated: FeatureRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written; changes with every write; 0: never written |
| 4 | i32 | frame | the simulation frame it was written in (0: before the first frame) |
| 8 | u16 | featureDefId | its definition |
| 10 | u8 | team | the feature's team: a wreck's is the dead unit's, the map's features are Gaia's (255: none) |
| 11 | u8 | flags | bit 0 `LIVE`: the slot holds a feature |
| 12 | f32 ×3 | position | its base, elmos |
| 24 | i16 ×4 | orientation | quaternion, as in a unit record (wrecks lie on slopes; Lua can turn features) |
<!-- end generated -->

Read as words: word 2 is `featureDefId | team << 16 | flags << 24`; words 6 and 7 the orientation.

**Writing (engine side):** when the block is created, every feature there is is written (no events: a reader takes them by reading every slot once). Then each frame, in `GameFramePost` after the projectiles and before the frame's slot is published: the slots of features destroyed since the last frame are emptied (`flags` 0, a new sequence, the rest kept); features created or moved since then are read and their slots written, but only if what the slot says changed (definition, team, position or orientation, compared bit for bit); and, round robin, `ceil(capacity / 64)` slots are compared with their features, which catches changes no call-in announces (Lua turning a feature, a removal without a call-in) within 64 frames. Every slot write is followed by a Feature event in the ring (published with the frame's other events), then `writes` and `liveCount` are stored.

**Reading, and catching up:** as with projectiles, the sequence is the slot's generation. A reader reads every slot once (at the start, or after a dump). After that, when `writes` is unchanged nothing changed; otherwise it copies the slots that the Feature events it just read name (whose sequence is even and differs from the one it has, checked again after copying). A reader that lost events (the event ring's gap) reads every slot again; a slot found being written is left for the next read, which then reads every slot. A reader that skipped frames gets every current feature this way, and never sees intermediate positions (features rarely move: a falling wreck, a tree pushed over).

**Size.** 32 bytes per slot written (plus the 48-byte event), in place; nothing for features that stay.

## Icon types 

A table like the unit definitions' (16-byte header, `recordBytes` 128), written once before the block runs. Record 0 is the engine's `default` icon type; the others are the game's `gamedata/icontypes.lua`, read with the engine's own Lua parser as `CIconHandler` reads it. A unit definition's `iconType` names its record.

<!-- generated: IconTypeRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `PRESENT`; bit 1 `RADIUS_ADJUST`: the icon's size scales with the unit's radius / 30; bit 31 `TRUNCATED`: a string was cut |
| 4 | f32 | size | `size` (relative to the base icon size) |
| 8 | f32 | distance | `distance` (multiplier of the distance the icon appears at) |
| 12 | f32 | drawOrder | `drawOrder` as the file sets it explicitly (the exporter runs the file without file access: BAR's computes most draw orders by reading every unit file; the renderer does not use it) |
| 16 | f32 ×4 | texCoords | u0, v0, u1, v1 within the bitmap |
| 32 | char[32] | name | the icon type's name |
| 64 | char[64] | bitmap | the image in the game's archives (e.g. `icons/ship_t2_aa_flak.png`); ask for it as an asset |
<!-- end generated -->

How the engine switches between a unit's model and its icon (with icons drawn as UI, as BAR has them) is the renderer's; the renderer's rule and where it differs from the engine are in `renderer/ts/scene/src/units/icon-rule.ts`.

## Builders at work 

A 32-byte header, then `capacity` records of 32 bytes, rewritten whole every simulation frame (before the frame slot is published) under the header's sequence:

<!-- generated: BuilderListHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | frame | the frame the list describes (−1: never written) |
| 8 | u32 | count | records in use |
| 12 | u32 | capacity | records it can hold |
| 16 | u32 | recordBytes | 32 |
| 20 | u32 | recordsOffset | from the list's start (32) |
| 24–31 | | reserved | |
<!-- end generated -->

<!-- generated: BuilderRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | builderId | the unit at work |
| 4 | u8 | action | `BuildAction` |
| 5 | u8 | targetType | `BuildTarget`: 0 a place, 1 a unit, 2 a feature |
| 6 | u8 | nanoPieceCount | entries used in nanoPieces |
| 7 | u8 | team | the builder's team |
| 8 | u8 ×4 | nanoPieces | the builder's nano pieces (piece indices of its model) as the engine knows them so far; `NO_NANO_PIECE`: none |
| 12 | u32 | targetId | unit or feature id, or `NO_TARGET` |
| 16 | f32 ×3 | target | where the stream goes: the target's middle (or the terraformed place) |
| 28 | f32 | targetRadius | the target's radius |
<!-- end generated -->

Read as words: word 1 is `action | targetType << 8 | nanoPieceCount << 16 | team << 24`. Plain reads of the engine's builder fields (`curBuild`, `curReclaim`, `curResurrect`, `curCapture`, `terraforming`) and its nano piece cache; nothing is changed. Factories are not listed (their building is shown by the unit under construction).

## Ground 

Written once, with the map description, before the block's state becomes `Running`. What the engine's SMF ground shader draws with besides the map's tiles (whose files the SMF file names): the values of `CMapInfo::smf`, `::splats` and `::light` as the engine read them from the map's `mapinfo.lua` (with the engine's defaults), names resolved to paths in the engine's file system the way the engine looks them up. An empty name: the map sets none. Lua's later changes (`Spring.SetMapShadingTexture` and the like) are not carried.

<!-- generated: GroundRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `DIFFUSE_ALPHA`: the splat detail normals' alpha is a detail colour (`splatDetailNormalDiffuseAlpha`); bit 31 `TRUNCATED`: a string was cut |
| 4 | f32 ×4 | splatScales | `splats.texScales`: repeats per elmo of each splat texture |
| 20 | f32 ×4 | splatMults | `splats.texMults`: each splat's strength |
| 36 | f32 ×3 | ambient | `lighting.groundAmbientColor` |
| 48 | f32 ×3 | diffuse | `lighting.groundDiffuseColor` |
| 60 | f32 ×3 | specular | `lighting.groundSpecularColor` |
| 72–127 | | reserved | |
| 128 | char[128] | detailTex | `resources.detailTex` (drawn where the map has no splat normals) |
| 256 | char[128] | splatDistrTex | the splats' weights over the whole map, one channel per splat |
| 384 | char[128] ×4 | splatDetailNormalTex | per splat: a tangent-space normal (RGB) and, with `DIFFUSE_ALPHA`, a detail colour (A) |
| 896 | char[128] | blendNormalsTex | `resources.detailNormalTex`: a normal map over the whole map (RGB) with its strength (A) |
| 1024 | char[128] | specularTex | `resources.specularTex`: the sun's highlight over the whole map, colour (RGB) and exponent (A × 16); without it the ground's highlight is `specular` with the lighting record's `specularExponent` |
<!-- end generated -->

Orientation, as the engine samples them (checked against the heightmap's slopes): map-wide textures are addressed with `u = x / mapWidth`, `v = z / mapHeight`, but the engine flips DDS files on load, so a DDS file's first row is the map's far edge (`z` = map height); other images (TGA, PNG) are read top row first at `z` = 0. Tangent-space normals are in the engine's frame of the surface normal `n`: `t = normalize(n × (−1, 0, 0))`, `s = n × t`, world = `s · x + t · y + n · z`.

## Teams and players 

What BAR's top bar and player list show, from the engine's `CTeam` and `CPlayer` (plain reads).

### Team state table 

A 32-byte header, then one 64-byte record per team id (the team table's count):

<!-- generated: TeamStateHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | frame | the frame the values are from (−1: never written) |
| 8 | u32 | count | records (teams) |
| 12 | u32 | recordBytes | 64 |
| 16 | u32 | recordsOffset | from the table's start (32) |
| 20 | f32 ×3 | wind | the wind of that frame (`Spring.GetWind`'s vector: direction times strength) |
<!-- end generated -->

<!-- generated: TeamStateRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `PRESENT`; bit 1 `DEAD`: `CTeam::isDead` |
| 4 | u32 | unitCount | `CTeam::GetNumUnits()` |
| 8 | f32 ×7 | metal | current (`res`), storage (`resStorage`), pull (`resPrevPull`), income (`resPrevIncome`), expense (`resPrevExpense`), share (`resShare`), excess (`resPrevExcess`): the values of `Spring.GetTeamResources(team, "metal")` in its order, without sent and received |
| 36 | f32 ×7 | energy | the same for energy |
<!-- end generated -->

**Writing:** in `GameFramePost`, before the frame slot is published, each team's record is made and compared bit for bit with the one published; if any differs the whole table is rewritten under its sequence, with `frame`. The engine updates income and expense once per resource period (`CTeam::SlowUpdate`), the current amounts whenever units use or make resources, so most frames rewrite it. **Size:** `32 + 64 · teams` bytes per frame written (1,120 bytes on the 8v8 with its 17 teams).

### Player table 

A table like the team table (16-byte header with `sequence`, `count`, `recordBytes` 64, `recordsOffset` 16), record `i` for player number `i` (every player and spectator of the game, the engine's `CPlayerHandler::ActivePlayers()` when the block is made; in a replay these are the recorded game's):

<!-- generated: PlayerRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | player number |
| 4 | i32 | team | the team the player controls (for a spectator, the engine's value: the team it last watched) |
| 8 | u32 | flags | bit 0 `PRESENT`; bit 1 `SPECTATOR`; bit 2 `ACTIVE`: connected; bit 3 `FROM_DEMO`: the player of a recorded game, not the viewer; bit 4 `DESYNCED`; bit 31 `TRUNCATED`: a string was cut |
| 12 | f32 | cpuUsage | 0..1 (`CPlayer::cpuUsage`, from the recorded player info messages); 0 for a replay's viewer |
| 16 | i32 | ping | milliseconds (`CPlayer::ping`; `PATHING_FLAG` 0xffffffff as the engine has it); 0 for a replay's viewer |
| 20 | i32 | rank | `PlayerBase::rank`, −1: none |
| 24 | char[4] | country | `PlayerBase::countryCode` (two letters) |
| 28 | | reserved | |
| 32 | char[32] | name | the player's name |
<!-- end generated -->

**Writing:** once when the block is made; then once a second of game time (every 30 frames) the records are made again and compared, and the table is rewritten when one differs. **Size:** `16 + 64 · players` when it changes (cpu and ping change about once a second per player).

## The view : one ally team's line of sight, on request

A renderer that shows the game as one ally team sees it asks for that ally team's view. The engine side then publishes, for that ally team, each unit's line-of-sight status (a byte per unit id, every frame), its line-of-sight grid (every 15 frames) and the position error of every unit it sees only by radar (every frame). When the request changes, all three are written at once, on the engine's next draw tick, also while the game is paused. Everything is a plain read: `CUnit::losStatus[allyTeam]`, `CUnit::GetErrorVector(allyTeam)`, `CUnit::leavesGhost`, and the `CLosMap` counts of `CLosHandler::los`, `airLos`, `radar`, `sonar`, `jammer` and `sonarJammer` (`GetLosMap()`), never the functions that update them. Only one ally team at a time is published (the engine keeps them all; a spectator in the engine also sees one at a time).

### View request (32 bytes, written by the renderer)

<!-- generated: ViewRequest (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | allyTeam | the ally team to show; `NO_ALLY_TEAM`: none (the full view) |
| 8–31 | | reserved | |
<!-- end generated -->

### View (written by the engine side)

A 64-byte status, then the unit flags, the grid and the radar errors, each under its own sequence, at offsets the status gives (from the view's start):

<!-- generated: ViewStatus (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | allyTeam | the ally team shown; `NO_ALLY_TEAM`: none |
| 8 | i32 | sinceFrame | the frame it was applied at |
| 12 | u32 | requestSequence | the last request applied |
| 16 | u32 | unitFlagsOffset | `ViewPartHeader`, then a byte per unit id (`ViewFlags`) |
| 20 | u32 | unitFlagsCapacity | bytes (`maxUnits`: one per unit id) |
| 24 | u32 | gridOffset | `ViewPartHeader`, then `gridWidth · gridHeight` bytes (`GridBits`), rows along z |
| 28 | u32 | gridWidth | cells along x (the engine's line-of-sight map: `mapx >> losMipLevel`) |
| 32 | u32 | gridHeight | cells along z |
| 36 | f32 | gridCellSize | elmos per cell (`SQUARE_SIZE << losMipLevel`; 64 in BAR) |
| 40 | u32 | radarOffset | `ViewPartHeader`, then `RadarErrorRecord`s |
| 44 | u32 | radarCapacity | records the radar error list holds (`maxUnits`) |
| 48–63 | | reserved | |
<!-- end generated -->

Each of the three parts starts with a 16-byte header:

<!-- generated: ViewPartHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | frame | the simulation frame it describes (−1: never written) |
| 8 | i32 | allyTeam | the ally team it is for |
| 12 | u32 | count | unit flags: bytes that changed in the last write; grid: 0; radar errors: records in use |
<!-- end generated -->

**Unit flags** (`unitFlagsCapacity` bytes after the header, byte `i` for unit id `i`): bit 0 `LOS` (`LOS_INLOS`: in the ally team's line of sight now), bit 1 `RADAR` (`LOS_INRADAR`: a radar or sonar contact now), bit 2 `PREV_LOS` (`LOS_PREVLOS`: it has been seen), bit 3 `CONT_RADAR` (`LOS_CONTRADAR`: in radar ever since it was last seen, so its type is known), bit 4 `LEAVES_GHOST` (`CUnit::leavesGhost`: a building the game draws as a ghost where it was last seen); bits 5–7 0. Units of the viewed ally team have bits 0–3 (the engine sets them for allies). Only the bytes of live units are meaningful (the units of the frame being drawn); bytes of other ids keep old values. The engine updates `losStatus` during its frame; the flags are as it left them.

**Grid** (`gridWidth · gridHeight` bytes after the header, rows along z, padded to 64 bytes). Cell `(i, j)` covers `x ∈ [i·c, (i+1)·c)`, `z ∈ [j·c, (j+1)·c)` for `c = gridCellSize`. Its byte: bit 0 `LOS` (the ally team's line-of-sight count there is not 0, or it has global line of sight), bit 1 `AIR_LOS` (air line of sight, which the engine keeps at its own, coarser mip level), bit 2 `RADAR` (radar coverage not jammed: the engine's `CLosHandler::InRadar(pos)` for a point above water), bit 3 `SONAR` (sonar coverage not sonar-jammed: the same for a point under water); bits 4–7 0. Maps with another mip level than the line of sight's are read at the square holding the cell's middle (the engine's `PosToSquare`). Jammers, with the game's common jammer map (`separateJammers` false, BAR's), jam everyone's radar as in the engine; with separate jammers they are not applied to the grid.

**Radar errors** (records of 16 bytes after the header): where the ally team's radar places a unit it sees only by radar, from the unit's position (the engine draws a radar contact at its middle plus this).

<!-- generated: RadarErrorRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | the unit (`RADAR` and not `LOS`) |
| 4 | f32 ×3 | error | from the unit's position to where the ally team's radar places it (the engine's `GetErrorVector(allyTeam)`) |
<!-- end generated -->

**Writing:** in `GameFramePost` before the frame slot is published, while a view is shown: the unit flags (only the bytes that changed are stored) and the radar errors every frame, the grid every 15 frames (`VIEW_GRID_FRAMES`, half a second) if a byte of it changed (made in bands of rows on the engine's worker threads, which are idle while the exporter runs). A new request is applied on the engine's next draw tick (`Update`): the status is written, then all three parts for the units and maps as they are, so that a paused game shows the new view at once. A request for −1 (or an ally team that does not exist, which is shown as −1) stops the writes.

**Reading:** a renderer reads the status when its sequence changes, then the three parts when their sequences change and their `allyTeam` is the one it shows. What a renderer makes of the flags (hiding units, ghosts, radar dots) is its own; the renderer's rules are in [renderer.md](renderer.md).

**Size.** Per frame while a view is shown: the unit flags that changed (a byte each, a few hundred a frame on the 8v8), 16 bytes per radar contact, and every 15 frames, if it changed, the grid (the 8v8's Supreme Isthmus: 192 × 192 = 36,864 bytes; the 1v1's Isidis Crack: 112 × 112 = 12,544). Nothing while no view is asked for.

## Unit details , on request

What BAR's info panel shows for a selected unit beyond the frame records, for one unit at a time.

### Details request (32 bytes, written by the renderer)

<!-- generated: DetailsRequest (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | unitId | the unit; `NO_UNIT`: none (stop answering) |
| 8–31 | | reserved | |
<!-- end generated -->

### Details answer (4,096 bytes, written by the engine side)

<!-- generated: DetailsAnswer (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | requestSequence | the request it answers |
| 8 | u32 | unitId | the unit |
| 12 | i32 | frame | the simulation frame the values are from |
| 16 | u32 | status | `DetailsStatus` |
| 20 | u16 | unitDefId | its definition |
| 22 | u8 | team | its team |
| 23 | u8 | flags | bit 0 `BEING_BUILT`; bit 1 `STUNNED`; bit 2 `CLOAKED`; bit 3 `FACTORY`: the definition's `IsFactoryUnit`; bit 4 `BUILDER`: the definition's `IsBuilderUnit` |
| 24 | f32 | health | its health |
| 28 | f32 | maxHealth | its maximum health |
| 32 | f32 | experience | its experience |
| 36 | f32 | buildProgress | its build progress (0..1) |
| 40 | f32 | paralyzeDamage | its paralyze damage |
| 44 | f32 ×4 | resources | metal made, metal used, energy made, energy used (`resourcesMake`, `resourcesUse`: what Lua's `GetUnitResources` gives) |
| 60 | u32 | buildeeId | the unit it is building (a factory's or a builder's `curBuild`); `NO_UNIT`: none |
| 64 | u16 | buildeeDefId | the built unit's definition |
| 66 | | reserved0 | |
| 68 | f32 | buildeeProgress | the built unit's `buildProgress` |
| 72 | u32 | commandCount | commands in its queue |
| 76 | u32 | commandsWritten | records in `commands` (at most `MAX_DETAIL_COMMANDS`) |
| 80 | u32 | commandsOffset | from the answer's start (512) |
| 84 | u32 | commandBytes | 32 |
| 88 | u32 | rallyCount | a factory's orders for the units it makes (`CFactoryCAI::newUnitCommands`) |
| 92 | u32 | rallyWritten | rally records in `commands` after the queue's `commandsWritten` (at most `MAX_RALLY_COMMANDS`) |
| 96 | u32 | shieldPercent | enabled shield charge in percent (0 for none or empty) |
| 100 | i32 | reloadFrom | start frame of the slowest weapon's reload |
| 104 | i32 | reloadUntil | ready frame of that reload (0 for none) |
| 108–127 | | reserved1 | |
| 128 | char[64] | humanName | the definition's `humanName` (BAR's English name) |
| 192 | char[128] | tooltip | the definition's `tooltip` |
| 320 | char[128] | buildPic | the definition's picture as a path in the game's archives (`unitpics/<buildPicName>`); ask for it as an asset |
| 448–511 | | reserved2 | |
| 512 | CommandRecord ×112 | commands | the first commands of its queue (`CCommandAI::commandQue`, in order), then its rally orders |
<!-- end generated -->

**Command record (32 bytes).** For a factory the queue is its build queue (consecutive build commands of one definition are one row in BAR's panel: the renderer groups them).

<!-- generated: CommandRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | i32 | id | the engine's command id; a negative id builds unit definition `−id` |
| 4 | u32 | options | the command's option bits |
| 8 | u32 | paramCount | the command's parameters (the first `COMMAND_PARAMS` are here) |
| 12 | f32 ×5 | params | the first parameters (positions are three of them, a target is its id) |
<!-- end generated -->

**Writing:** in the event client's `Update` (the engine's draw tick, also while paused), when a new complete request is there; after that, again at the first draw tick 10 or more simulation frames after the last answer, while the request stands. Plain reads of the unit and its command AI. **Size:** 4,096 bytes per answer, at most three a second of game time.

**Rally orders.** A factory's orders for the units it makes (BAR draws them from the factory when it is selected) follow its queue's records in `commands`: records `commandsWritten` to `commandsWritten + rallyWritten`. The queue's records are capped so that up to `MAX_RALLY_COMMANDS` rally records fit.

## Several units' orders, on request

A selection's orders together: the renderer names up to 64 units, and the answer holds every one's queue (and rally orders) as of one frame, so that a group's orders are current together. The details request stays for the unit view.

### Orders request (288 bytes, written by the renderer)

<!-- generated: OrdersRequest (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | count | unit ids in `unitIds` (0: stop answering) |
| 8–31 | | reserved | |
| 32 | u32 ×64 | unitIds | the units |
<!-- end generated -->

### Orders answer (66,624 bytes, written by the engine side)

<!-- generated: OrdersAnswer (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | requestSequence | the request it answers |
| 8 | i32 | frame | the simulation frame the queues are from |
| 12 | u32 | count | entries in use |
| 16 | u32 | poolOffset | the command pool, from the answer's start (1,088) |
| 20 | u32 | poolCapacity | records the pool holds (`ORDER_POOL_RECORDS`) |
| 24 | u32 | recordsWritten | records in use in the pool |
| 28 | u32 | commandBytes | 32 |
| 32–63 | | reserved | |
| 64 | OrdersEntry ×64 | entries | per unit asked for, in the request's order |
| 1088 | CommandRecord ×2048 | pool | the command records of every entry |
<!-- end generated -->

<!-- generated: OrdersEntry (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | unitId | the unit |
| 4 | u16 | first | its first record in the pool |
| 6 | u16 | commandsWritten | its queue's records in the pool |
| 8 | u16 | commandCount | commands in its queue (at most 65,535) |
| 10 | u8 | rallyWritten | rally records after the queue's |
| 11 | u8 | rallyCount | a factory's rally orders (`newUnitCommands`) |
| 12 | u8 | status | `OrdersStatus` |
| 13 | | reserved | |
<!-- end generated -->

**Writing:** as the details answer: in `Update` when a new complete request is there, then again 10 or more frames after the last answer while it stands (`count` 0 stops it). Each unit's share of the pool is `min(MAX_DETAIL_COMMANDS, ORDER_POOL_RECORDS / count)` records, its rally records first given room (at most `MAX_RALLY_COMMANDS`). **Size:** 66,624 bytes in the block; per answer only the header, the entries in use and their records are written. The stream player answers it from the recording's details track (every unit's queue every 10 frames): recordings do not grow.

## Team statistics and game events 

What the playback bar's graphs (damage, units) and markers show, from the engine itself: its own team statistics and the events the exporter receives as an event client (`UnitFinished`, `UnitDestroyed`, `TeamDied`, `ProjectileCreated`). Plain reads; nothing in the simulation changes.

### Team statistics table 

A 32-byte header, then one 80-byte record per team id (the team table's count):

<!-- generated: TeamStatisticsHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | frame | the frame the values are from (−1: never written) |
| 8 | u32 | count | records (teams) |
| 12 | u32 | recordBytes | 80 |
| 16 | u32 | recordsOffset | from the table's start (32) |
| 20 | u32 | historyFrames | the engine's own history interval (`TeamStatistics::statsPeriod` × 30 = 450 frames): `CTeam::statHistory` holds these totals as of every 450th frame |
| 24–31 | | reserved | |
<!-- end generated -->

<!-- generated: TeamStatisticsRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `PRESENT` |
| 4 | f32 ×2 | metalUsed, energyUsed | resources used |
| 12 | f32 ×2 | metalProduced, energyProduced | resources produced |
| 20 | f32 ×2 | metalExcess, energyExcess | resources wasted |
| 28 | f32 ×2 | metalReceived, energyReceived | from allies |
| 36 | f32 ×2 | metalSent, energySent | to allies |
| 44 | f32 ×2 | damageDealt, damageReceived | damage, without overkill |
| 52 | i32 | unitsProduced | units finished |
| 56 | i32 | unitsDied | units lost |
| 60 | i32 | unitsReceived | units given by allies |
| 64 | i32 | unitsSent | units given to allies |
| 68 | i32 | unitsCaptured | units captured |
| 72 | i32 | unitsOutCaptured | units captured by others |
| 76 | i32 | unitsKilled | enemy units killed |
<!-- end generated -->

The values are the team's current `TeamStatistics` (`CTeam::GetCurrentStats()`): running totals since the game's start, which the engine itself appends to its history every 450 frames. Damage is added as it is dealt (`CUnit::DoDamage`), resources at each resource update. A reader that wants a rate takes the difference of two samples.

**Writing:** in `GameFramePost`, every 30th frame (once a second of game time), each team's record is made and compared bit for bit with the one published; if any differs the whole table is rewritten under its sequence, with `frame`. **Size:** `32 + 80 · teams` bytes at most once a second (1,392 bytes on the 8v8 with its 17 teams).

### Game event log 

A 32-byte header, then `capacity` 16-byte records, filled from the first in the order the events happened:

<!-- generated: GameEventLogHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | count | records in the log |
| 8 | u32 | capacity | records it can hold (`GAME_EVENT_CAPACITY` in the exporter) |
| 12 | u32 | recordBytes | 16 |
| 16 | u32 | recordsOffset | from the log's start (32) |
| 20 | u32 | lost | events after the log was full (not stored) |
| 24–31 | | reserved | |
<!-- end generated -->

<!-- generated: GameEventRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | i32 | frame | the simulation frame it happened in |
| 4 | u8 | kind | `GameEvent` |
| 5 | u8 | team | the team (`NO_TEAM` for an ally team's event) |
| 6 | u8 | allyTeam | its ally team |
| 7 | | reserved | |
| 8 | u32 | def | the unit definition (commander, tiers) or the weapon definition (launch); 0 otherwise |
| 12 | u32 | unitId | the unit (commander, tiers); `NO_UNIT` otherwise |
<!-- end generated -->

A first tier 3 unit of an ally team that never finished a tier 2 unit marks both tiers in the same frame. **Writing:** the exporter collects the events as the engine reports them during the simulation frame and appends them in `GameFramePost` under the log's sequence (nothing is written in a frame without events). A reader keeps the count it has read and copies the records after it. **Size:** 16 bytes per event; the 8v8 has about 130.

## Sound 

What to play, where and how loud, as the engine would play it: a table of the sounds and a Sound event in the event ring for each sound played.

### Sound item table 

A table (`TableHeader`, then records by sound id; record 0 is "no sound"), written once at the start: every sound a Sound event can name. The engine side builds it from the weapon definitions' fire and hit sounds (and, as they are added, the other sources events come from), resolving each name as the engine's sound system does with `gamedata/sounds.lua`, which it parses itself (headless engines parse it and drop it).

<!-- generated: SoundItemRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `PRESENT`: the record describes a sound (id 0 does not); bit 1 `IN3D`: played at its position (the item's `in3d`); else at the listener; bit 31 `TRUNCATED`: a string was cut |
| 4 | f32 | gain | the item's `gain` (1) |
| 8 | f32 | gainMod | `gainmod`, 0..1 (0) |
| 12 | f32 | pitch | `pitch` (1) |
| 16 | f32 | pitchMod | `pitchmod`, 0..1 (0) |
| 20 | f32 | rolloff | `rolloff` (1): the distance model's rolloff factor is `5 · rolloff · min(1, 600 / camera height)`, reference distance 200 elmos (OpenAL's inverse distance, clamped) |
| 24 | f32 | maxDist | `maxdist`: not played beyond it, in elmos; 0: no limit |
| 28 | i32 | priority | `priority` (0): a full set of voices gives way only to a higher one |
| 32 | u32 | maxConcurrent | `maxconcurrent` (16): plays of this item at once |
| 36–63 | | reserved | |
| 64 | char[64] | name | the sound's name as the definitions use it (`flashemg`) |
| 128 | char[128] | file | the sound's file in the game's archives, lower case (`sounds/weapons/flashemg.wav`); ask for it as an asset |
<!-- end generated -->

### Sound events 

`EventType::Sound` (5) in the event ring: `weaponDefId` is the sound id, `kind` the `SoundChannel`, `position` where (with `SoundEventFlags::Positioned`), `radius` the volume (the definition's volume for the sound, or the gadget's), `unitId` and `team` the source, `flags` `SoundEventFlags`. Sources: every `Channels::Battle`/`General` `PlayRandomSample` the simulation makes (weapon fire: once per shot, or once per salvo with `soundTrigger`), read by a forwarding channel the engine side puts in front of the engine's; every explosion with a weapon (its dry or wet hit sound by the engine's rule, from the `Explosion` call-in). **Playing it like the engine:** gain `volume · item gain (± gainMod) · channel volume · master`, a positioned sound through an inverse distance model clamped below the reference distance 200 elmos with rolloff factor `5 · rolloff · min(1, 600 / (camera height above the ground))`, the listener at the camera; not played beyond `maxDist`; at most `maxConcurrent` plays of an item; with all voices busy, a new sound takes the lowest-priority voice only if its priority is higher. **Size:** 48 bytes per sound, as many as weapon shots and explosions with sounds.

## Picking and selection 

Nothing in the block: the renderer picks units itself, from what it drew in its last frame, without asking the engine side. For a click (`units/unit-batches.ts` `pickAt`, `units/pick-ray.ts`) the ray through the pixel picks the nearest unit whose collision ellipsoid it meets, as the engine's `GuiTraceRay` (a unit inside a factory before the factory); where it meets none, the drawn unit nearest the camera whose icon or footprint holds the pixel. A box picks the drawn units whose square on screen overlaps it. What a selection shows comes from the frame records (name by definition, health, build progress) and the details answer.

## What a recording must store

A recorded stream replays the block without an engine, so what the engine side answers on request needs a recorded form:

- **Team states and players**, **team statistics and game events:** nothing beyond the stream itself (they are written into the block like frames; the recorder copies each when its sequence changed).
- **The view:** for every ally team (not only one), the `losStatus` bits of every unit whenever they change (a byte per change; or half a byte per unit per ally team per frame), the grid every 15 frames (one byte per cell, or less as runs), and the radar errors of radar contacts. On the 8v8: 2 playing ally teams × 4,000 units × 4 bits ≈ 4 KB per frame before compression, plus 2 × 36,864 bytes every 15 frames.
- **Details:** for every unit that could be selected, its command queue whenever it changes (a log of queue changes per unit), its experience and resources every few frames, and the definitions' names, tooltips and pictures once.

## Strings 

UTF-8 in fixed-size fields, padded with NUL bytes. A value longer than the field minus one byte is cut, and the record's `TRUNCATED` flag (bit 31 of its flags) is set.

## Map description 

Written once, before the block's state becomes `Running`.

<!-- generated: MapInfoRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `HAS_WATER`: some terrain is below height 0 and the map's water is drawn there; bit 1 `VOID_WATER`: below 0 is void, not water |
| 4 | f32 | minHeight | lowest terrain at the start |
| 8 | f32 | maxHeight | highest terrain at the start |
| 12 | f32 ×3 | waterSurfaceColour | the map's water surface colour (0..1) |
| 24 | f32 ×3 | waterPlaneColour | the map's water plane colour (0..1) |
| 36–63 | | reserved | |
| 64 | char[64] | name | the map's name |
| 128 | char[128] | fileName | the map file in the engine's file system (e.g. `maps/Isidis crack 1.1.smf`); ask for it as an asset |
<!-- end generated -->

## Lighting 

Written once, with the map description, before the block's state becomes `Running`. The values are the engine's `CMapInfo::light`, read from the `lighting` table of the map's `mapinfo.lua`, with the engine's defaults for anything the map does not set (`sunDir` (0, 1, 2) normalised, `unitAmbientColor` 0.4, `unitDiffuseColor` 0.7, `unitSpecularColor` = diffuse, `specularExponent` 100). Changes Lua makes later (`Spring.SetSunLighting`, `Spring.SetSunDirection`) are not carried.

<!-- generated: LightingRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | f32 ×3 | sunDirection | towards the sun, normalised (`sunDir`) |
| 12 | f32 | specularExponent | `specularExponent` |
| 16 | f32 ×3 | modelAmbient | `unitAmbientColor` (0..1) |
| 28 | | reserved0 | |
| 32 | f32 ×3 | modelDiffuse | `unitDiffuseColor` |
| 44 | | reserved1 | |
| 48 | f32 ×3 | modelSpecular | `unitSpecularColor` |
| 60 | | reserved2 | |
<!-- end generated -->

## Water 

Written once, with the map description, before the block's state becomes `Running`. The values are the engine's `CWaterRendering` after `Init` (the map's mapinfo.lua `water` block, with the engine's defaults for anything the map does not set). Changes Lua makes later (`Spring.SetWaterParams`) are not carried.

<!-- generated: WaterRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | flags | bit 0 `PRESENT`: the record holds the map's water (0 before the map is published) |
| 4 | f32 ×3 | absorb | `absorb`: sea floor colour lost per elmo of depth |
| 16 | f32 ×3 | baseColour | `baseColor`: sea floor colour at the surface |
| 28 | f32 ×3 | minColour | `minColor`: sea floor colour at most depth |
| 40 | f32 | surfaceAlpha | `surfaceAlpha`: share of the surface colour |
| 44 | f32 | ambientFactor | `ambientFactor`: ambient light on the surface |
| 48 | f32 ×3 | specularColour | `specularColor`: the sun's highlight |
| 60 | f32 | specularFactor | `specularFactor` |
| 64 | f32 | specularPower | `specularPower` |
| 68 | f32 | fresnelMin | `fresnelMin`: reflection looking straight down |
| 72 | f32 | fresnelMax | `fresnelMax` |
| 76 | f32 | fresnelPower | `fresnelPower` |
| 80–127 | | reserved | |
<!-- end generated -->

## Terrain changes

The heightmap region holds the current heights. The engine changes its heightmap during a game (craters, the ground levelled under a new building, terraforming, Lua's `Spring.SetHeightMap`); each change ends in `CReadMap::UpdateHeightMapSynced` with the rectangle changed, which reports it through a weak call (seam S29, [seams.md](seams.md)). The exporter keeps the frame's rectangles and, in `GameFramePost` before the frame is published, copies their heights from the engine's corner heightmap into the region and logs them. A frame's rectangles beyond `TERRAIN_CHANGES_PER_FRAME` are logged as their bounding rectangle, so the log loses nothing. An explosion's crater grows over the engine's explosion lifetime (`EXPLOSION_LIFETIME` frames, its heights changed each frame) and is reported once, when it is done: the drawn crater appears whole when the simulation's is.

<!-- generated: TerrainLogHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while the engine side writes heights or records, even when complete |
| 4 | u32 | written | rectangles logged so far; rectangle `n` is in record `n mod capacity`. Written before `sequence` becomes even |
| 8 | u32 | capacity | records in the log (a power of two; the engine side: 4,096) |
| 12 | u32 | recordBytes | 16 |
| 16 | u32 | recordsOffset | from the log's start (32) |
| 20 | i32 | frame | the frame of the last rectangle logged (-1: none) |
| 24–31 | | reservedWords | |
<!-- end generated -->

<!-- generated: TerrainChangeRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | i32 | frame | the simulation frame whose heights these are |
| 4 | u16 ×2 | x1, z1 | first vertex (column, row) |
| 8 | u16 ×2 | x2, z2 | last vertex (column, row), included |
| 12 | | reserved | |
<!-- end generated -->

**Reading:** a reader keeps `read`, the log's `written` as of its last copy (0 at the start, when it copies the whole heightmap). When `written` differs, it copies the heights of rectangles `[read, written)`, or the whole heightmap if more than `capacity` were logged meanwhile, while `sequence` is even, and checks that `sequence` did not change during the copy (else it keeps `read` and copies again later). **Size:** the log is 64 KB in the block; a rectangle is a few hundred heights (an explosion's crater, a building's footprint and its edge).

## Command channel (live play)

The page's messages to the engine, in a ring beside the block (the locator's `commandsAddress`; not in the block, so a recording never carries it, and it is part of the live version). The renderer writes a message into the ring's next slot and then `written`; the engine side applies the messages after `applied` in order on its draw tick and then writes the engine's selection, the last click's command and `applied`. The message kinds (`CommandKind`):

- **select**: the engine's selection is set to, or gains or loses, the units named (the player's own only).
- **order**: a command to the selection, through `CommandNotify` (LuaUI's widgets may take it) and then `GiveCommand`, as BAR's interface gives an order.
- **action**: a key's actions (BAR's action strings, one per line, in the key's binding order, with the modifier keys held), run as a key binding runs them: the GUI gives the selection's commands bound to an action at once (`wait`, the states; a command that waits for a click on the map is the page's), then the engine's action executors (`select`, `group`, cheats), then, if none took one, LuaUI. The engine's log says which part took them.
- **luaRequest**: a request (`text`, with its number in `commandId`) for LuaUI's data source, a widget of ours (`pages/player/skirmish/widgets/luaui-data-source.mjs`) that has registered the Lua global `BarWebData`. The engine calls it through LuaUI's own cross-script call (`CLuaHandle::XCall`) with the text and queues the text it returns as the answer, which comes back in the answer ring (below). Without LuaUI, or without the widget, the answer is empty with the status `NoSource`.
- **defaultClick** and **commandClick**: a click on a unit, a feature or the ground (what the renderer drew under the pointer, and the ground point). The engine counts only what the player sees, takes the selection's default command for it (`GetDefaultCmd`, which LuaUI may change) or the chosen one, checks that the selection offers it, makes its parameters from its type as the engine's GUI does for a click, and gives it as an order.

The selection comes back in `selectedUnits` under a sequence lock (`selectionSequence`), so a change the engine makes itself (a control group, a select action, a death) reaches the page.

<!-- generated: CommandRing (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | written | messages written (by the renderer), with release order |
| 4 | u32 | applied | messages applied or refused (by the engine side), with release order |
| 8 | u32 | refused | messages the engine side refused (unknown kind, a count out of range, a click with no order, actions nothing in the engine took) |
| 12 | u32 | selectedCount | units in the engine's selection after `applied` (by the engine side) |
| 16 | u32 | slotCount | `COMMAND_SLOTS` (by the engine side) |
| 20 | u32 | messageBytes | 560 (by the engine side) |
| 24 | u32 | selectionSequence | rises by one before and after the engine side rewrites `selectedUnits` (odd while it writes), with release order |
| 28 | i32 | clickCommand | the command the last click message gave (−1: none or refused) (by the engine side) |
| 32 | u32 | keySequence | rises by one before and after the engine side rewrites the last key's fields below (odd while it writes), with release order |
| 36 | u32 | keyMessage | the last key message pressed (its `sequence`; 0: none) (by the engine side) |
| 40 | u32 | keyMicros | microseconds the engine took to apply it (by the engine side) |
| 44 | u32 | keyActionsLength | bytes of `keyActions` in use (by the engine side) |
| 48–63 | | reserved | |
| 64 | CommandMessage ×32 | messages | the ring's slots |
| 17984 | u32 ×2048 | selectedUnits | the engine's selection, ascending: the first min(`selectedCount`, `MAX_SELECTION_IDS`) (by the engine side) |
| 26176 | char[256] | keyActions | the actions the engine's key bindings gave the last key press, one per line (`command extra`), UTF-8, cut at a line that does not fit; the page carries out those that are its own (by the engine side) |
<!-- end generated -->

<!-- generated: CommandMessage (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | the message's number (1, 2, …), written last, with release order |
| 4 | u8 | kind | `CommandKind` |
| 5 | u8 | mode | `SelectMode` (select); `KeyEdge` (key) |
| 6 | u8 | options | the engine's command options (order, a click; the modifier keys of an action, of a key or of a luaRequest, held while LuaUI answers): 4 meta, 16 right button, 32 Shift, 64 Ctrl, 128 Alt |
| 7 | u8 | paramCount | parameters in use (order) |
| 8 | i32 | commandId | the engine's command id (order, commandClick), e.g. 10 move; the request's number (luaRequest); the SDL key code (key) |
| 12 | u16 | unitCount | unit ids in use (select) |
| 14 | u16 | textLength | bytes of `text` in use (action, luaRequest, uiInput) |
| 16 | f32 ×4 | params | the command's parameters (order), e.g. x, y, z of a position; a click's ground point |
| 32 | u32 | targetId | the unit's or the feature's id (a click on a unit or a feature); the SDL scan code (key) |
| 36 | u8 | targetKind | `TargetKind` (a click) |
| 37 | | reservedBytes | |
| 40–47 | | reserved | |
| 48 | u32 ×64 | unitIds | the units (select) |
| 304 | char[256] | text | the actions, one per line, UTF-8 (action); the request (luaRequest); the events (uiInput) |
<!-- end generated -->

### Answer ring

The answers of LuaUI's data source, in a second ring beside the block (the locator's `answersAddress`; live version only). An answer can be large (the unit definitions are some hundred kilobytes), so it is cut into chunks of `ANSWER_CHUNK_BYTES`: the engine side writes the chunks of an answer in order as slots are free (as many as there are on each draw tick) and then `written`; the renderer reads them after `taken`, puts them together by `requestId` and writes `taken`. A request is answered by one answer, whatever its status.

<!-- generated: AnswerRing (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | written | chunks written (by the engine side), with release order |
| 4 | u32 | taken | chunks read (by the renderer), with release order |
| 8 | u32 | slotCount | `ANSWER_SLOTS` (by the engine side) |
| 12 | u32 | chunkBytes | 16404 (by the engine side) |
| 16 | AnswerChunk ×16 | chunks | the ring's slots |
<!-- end generated -->

<!-- generated: AnswerChunk (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | requestId | the request's number (a luaRequest message's `commandId`) |
| 4 | u32 | index | this chunk's place in the answer |
| 8 | u32 | count | chunks in the answer |
| 12 | u32 | length | bytes of `data` in use |
| 16 | u32 | status | `AnswerStatus`; every chunk of an answer has the same |
| 20 | u8 ×16384 | data | the answer's text, UTF-8, cut anywhere |
<!-- end generated -->

### UI channel

What BAR's admitted 2D panels draw in LuaUI (the grid build menu, the order menu, the top bar and its buttons, the info panel, the tooltip, key help, the idle builders and unit groups bars, the mission info and the settings window; the list is `ADMITTED_PANELS` in `pages/player/barui/luaui-barui.mjs`), beside the block (the locator's `uiAddress`; live version only). It is a sibling of the answer ring rather than a use of it: a draw list is state that the next one replaces (a reader wants only the newest), it is pushed on the draw tick without a request, and at up to a few hundred KB it would take most of the answer ring's slots and queue behind or ahead of the data source's answers. A bridge in LuaUI (`pages/player/barui/lua/`) puts a recorder in place of the 2D `gl` calls and of the fonts' printing, draws each admitted panel's `DrawScreen` (no other draw call-in of any widget runs) and hands the draw list and its statistics to the engine side (`BarWebUI.Publish`), which copies them under the sequence lock. It draws about 60 times a second, but not again before the page has read the last list (its `seen` line, below) or 100 ms have passed, unless the player did something, and ten times a second while the simulation stands still and no pointer, key or selection stirred LuaUI for half a second (`lua/rest.lua`): BAR's panels animate even then, so each of their draws is a new list. An admitted panel's `Update` runs only in a round of the engine's loop that is drawn, and its next one gets the time of those left out (`Panels.UpdateWhenDrawn`): BAR's panels count on a draw after each `Update`, and the unit groups bar's next `Update` takes back a redraw it asked for that no draw has seen. The page's input for the panels comes as `UiInput` messages of the command ring; the engine side keeps their lines until the bridge takes them (`BarWebUI.TakeInput`) at the start of LuaUI's `Update`. Besides key lines, the page sends `seen <number>` after it reads a draw list: from then on, a list definition that list carried unchanged may come as a reference (`=`). The pointer lines are `view <w> <h>`, `move <x> <y> [unit|feature <id>] [ground <x> <y> <z>]` (wherever the pointer is over the game, in view pixels, y up, with what the page drew under it; LuaUI's `Spring.TraceScreenRay` at the pointer answers with it, since the headless engine's camera is not the page's), `press <x> <y> <button> [n]`, `release <x> <y> <button>`, `wheel <x> <y> <notches> [n]` (LuaUI's MouseWheel: up when notches > 0), `leave` (the pointer left the game, or the finger lifted: LuaUI's mouse is then over nothing), `offscreen` (a mouse left the window) and `cancel`. Every press and wheel turn over the game goes to LuaUI first, as the engine's mouse handler hands it (`lua/input.lua`): a widget that takes a press owns the mouse until every button is up and gets the moves and the release; a press none took is the page's world (selection, orders, placement), and LuaUI hears no more of it. A line that carries the page's number `n` is answered in the statistics (`P`); the page acts on the world speculatively and cancels when a panel took the press (`features/host.mjs`), and undoes its zoom when a panel took the wheel (`barui/wheel-gate.mjs`). `cmd_customformations2`'s mouse call-ins are the page's (`PAGE_MOUSE` in `luaui-barui.mjs`: the page draws formations). Switch lines (`lua/switches.lua`) are `widget on|off <name>` and `config <key> <int>`: the settings window shows the page's own range toggles and volumes. The bridge sets `Platform.glHaveGL4` and `glHaveNVidia` so BAR's window offers its high graphics presets.

<!-- generated: UiChannel (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | rises by one before and after the engine side writes (odd while it writes), with release order |
| 4 | u32 | published | draw lists the bridge has published (rises when `list` changes) |
| 8 | u32 | listLength | bytes of `list` in use |
| 12 | u32 | statsLength | bytes of `stats` in use |
| 16 | u32 | truncated | draw lists too long for `list`, not published |
| 20 | u32 | drawn | draw ticks the bridge has recorded (a list is published only when it changed) |
| 24 | f32 | luaMsTotal | the bridge's time in LuaUI over all `drawn` draw ticks (the panels' draws, the recording and the list), ms |
| 28 | u32 | inputTaken | UI input lines the bridge has taken |
| 32 | i32 | activeCommand | the command the engine's GUI has chosen for the next click (a build: −its unit definition), or 0 for none |
| 36–63 | | reserved | |
| 64 | char[4096] | stats | the bridge's statistics of the last draw tick, one record per line (UTF-8) |
| 4160 | u8 ×524288 | list | the draw list (UTF-8 text with byte strings) |
<!-- end generated -->

The list is text, one record per line, numbers separated by spaces; a text record's bytes follow its line. Coordinates are LuaUI's: pixels of the view, y up from the bottom. Records:

- `U <format> <width> <height> <number>`: the first line: the list format (4), the view size the panels laid out for, and the list's number (rises with each new list).
- `X <id> <name>`: a texture by its name in the game (`unitpics/armcom.dds`, `LuaUI/Images/...png`, with BAR's `:l:` options as the panel gave them).
- `F <id> <file> <px> <outlinePx> <outlineWeight>`: a font, by its file in the game.
- `D <key>` ... `E`: a list (a display list `d<id>`, or a texture the panels drew into `t<id>`, recorded in the texture's pixels), drawn where a `K` names it.
- `W <panel>`: the start of an admitted panel's part of the screen (its file name); what follows, up to the next `W`, is drawn by it (also what the lists it calls draw).
- `= <key>`: the list `key` as the reader holds it from a draw list it read before; sent only for a definition that a list the page has said (`seen`) it read carried unchanged within the last 300 lists. A reader holds every definition it read until no list it read has carried it for 600 lists (the newest carried wins).
- `G <texture> <src> <dst> <flags> <mode> <n> [r g b a]` and `n` vertices `x y [u v] [r g b a]` (colour 0..255) on the same line: a primitive in GL's mode (4 triangles, 5 strip, 6 fan, 7 quads, 8 quad strip, 9 polygon), which the reader triangulates. Texture 0: none, −1: the caller's (in a list); `src dst` the blend factors as GL's enums (0 0: the caller's); flags 1: the vertices carry no colour and take the caller's, 2: one colour for all, written once before the vertices, 4: the vertices carry texture coordinates. Positions to 0.1 px, texture coordinates to 4 places.
- `L <src> <dst> <flags> <width> <mode> <n> [r g b a]` and `n` vertices `x y [r g b a]`: lines (1 lines, 2 loop, 3 strip), flags as for `G`.
- `P <font> <size> <x> <y> <r> <g> <b> <a> <or> <og> <ob> <oa> <flags> <bytes>`, then the text's bytes and a newline: one line of text, its baseline's left end at x, y; flags 1 outline, 2 shadow; the text may hold BAR's colour codes (byte 255 and three bytes r g b).
- `K <list> <a> <b> <c> <d> <e> <f> <texture> <src> <dst> <r> <g> <b> <a>`: draws list `list` through the transform x' = a·x + c·y + e, y' = b·x + d·y + f, with the caller's texture, blend and colour; two more numbers `du dv` when the texture matrix moves the texture (an offset added to the texture coordinates of what the list draws).
- `S <x> <y> <w> <h>` and `S`: clip to a rectangle of the view, and no clip.

The statistics (`stats`) are text too, one record per line, rewritten on every draw tick:

- `T <panel> <draws> <msTotal> <msMax> <bytesMax> <budgetMs> <budgetBytes> <over>`: an admitted panel (its file name): draw ticks, its draw time in LuaUI over them and the longest (ms), the size of its largest part of a list (the definitions it reaches counted in full, whether sent so or as references), its budget, and the draw ticks whose part was over the size budget. The time budget is for the mean draw (a panel rebuilds its display lists now and then, which takes longer).
- `W <panel> <call> <count>`: a `gl` call the recorder does not support, made by the panel's code (refused: nothing is drawn and the call returns nothing), counted since the start. `gl.DepthTest(false)` is a no-op (2D draws have no depth; BAR's keybind editor resets it before each draw); `DepthTest(true)` stays refused. `gl.GetSun`, `gl.GetAtmosphere`, `gl.GetMapRendering` and `gl.GetWaterRendering` pass to the engine (queries that draw nothing; BAR's settings window reads them).
- `K <id> <taken>`: the answer to the last key line that asked for one (a nonzero id): 1 when a widget took the key, 0 when none did.
- `P <n> <taken> ...`: the answers to the last numbered press and wheel lines (up to 8, oldest first): the line's number and 1 when a widget took it, 0 when none did.
- `K 1` (one number): BAR's chat input is open (its public `WG.chat.isInputActive`); the page then gives the engine the keys its camera keeps otherwise.
- `V <team>`: the team the engine views as (`Spring.GetMyTeamID`; BAR's players list switches it with `specteam`), which the page links to its own fog view.
- `Z <paused> <name>`: the last pause or unpause of the game (1 or 0) and the name of the player who made it (empty when unknown), as our pause widget keeps it (`WG.barwebPause`, `player/skirmish/widgets/web_pause.lua`); no line before the first.
- `M <serial> <volume> <paused> <file>`: the music stream BAR's music widget asks for (the bridge catches its `Spring.PlaySoundStream`, `StopSoundStream`, `PauseSoundStream`, `SetSoundStreamVolume` and `SetConfigInt("snd_volmusic")` calls, lua/music.lua): the serial changes with every stream started or stopped, the volume is the stream's times the channel's (0..1), paused 1 or 0, and the file is a path in the game's files (last, it has spaces; empty: no stream). The page plays it and answers `Spring.GetSoundStreamTime` with the input line `music <serial> <played> <total>` (seconds; `0 0` when the track ended or cannot be played). A stream the page has not started answers as one just begun (0.001 of 3600 s), so that the widget does not pick another meanwhile.
- With the page's `uiprofile=1`: `E <timer> <value>`, the engine's timers' running totals (ms: Sim, Draw, unsynced Lua's call-ins and garbage collection; the game frame; LuaUI's memory, KB), and `C <widget:call-in> <calls> <ms> <kb>`, the largest call-in totals of the widgets and of the bridge's parts (time and KB allocated).

The sim worker's message `{barConfig: {config, widgetData?}}` carries what BAR's settings changed in the engine's config (key to text) and in the widgets' saved data (BYAR.lua's text) since the game began; the page keeps it and the next start writes it back.

What the page does with it (`pages/player/barui/option-settings.mjs`; the audit of every row of BAR's window, with its status, is `option-audit.mjs`): config keys set the page's volumes (master, the battle, general and interface sound channels, music), the camera (speeds, reverse and inverted, edge move, zoom to and from the cursor, nearest zoom), the double click time and drag threshold, the icon rule, the minimap's height and folding, and the quality preset. BAR's saved widget data, read as a Lua table (`widget-data.mjs`), sets the health bars, the selection rings' opacity, how strongly the fog darkens, the sensor rings' opacities, the metal spots' values and which defences' rings (air, ground; ally, enemy) show. Rows that do nothing in the page are left out of the window (`lua/rows.lua`); particle and decal budgets, nuke and long-range cannon rings, post-process colour, lights and shadows are left (`later` in the audit).

**Skirmish page input and placement** (page side, over the channels above): camera keys and edge scrolling are the page's; ground picks are ray-terrain; every press ends (host capture); a double click selects all units of that kind; the browser's menu never opens over the game. Placement shows the building's model as a translucent ghost with the engine's tints; extractors snap to spots as BAR's snap; Shift drags a line, whose blocked places are queued too, and Shift with Ctrl builds a ring around the unit or queued building under the pointer; ranges show while placing; every command the GUI holds is followed, and area-type commands are given by a drag, shown on the ground and on the minimap. The keyboard is the engine's own with BAR's bindings (live version 18).

## Tables : unit definitions and teams

Each table is a 16-byte header, then `count` records of `recordBytes`, record `i` describing id `i`:

<!-- generated: TableHeader (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while any record is being changed, even when complete; it changes with every change |
| 4 | u32 | count | records (highest id + 1) |
| 8 | u32 | recordBytes | the record's size |
| 12 | u32 | recordsOffset | from the table's start (16) |
<!-- end generated -->

A reader keeps the sequence it last read; when the sequence is even and different, it copies the table (all `16 + count · recordBytes` bytes), checks the sequence again and uses its copy. Tables change rarely (below), so this costs one atomic load per frame.

**Unit definition record (256 bytes).** Id 0 is not a definition (its flags are 0).

<!-- generated: UnitDefRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | the engine's unit definition id (the `unitDefId` of unit records) |
| 4 | u32 | flags | bit 0 `PRESENT`: the record describes a unit definition (id 0 does not); bit 1 `MODEL_KNOWN`: height, radius and textures are filled in (model loaded); bit 2 `CAN_FLY`; bit 3 `BUILDING`: immobile; bit 4 `COMMANDER`: `customParams.iscommander` is `1` or `true`; bit 31 `TRUNCATED`: a string was cut |
| 8 | f32 | footprintX | world units along x (the engine's footprint in squares times the square size) |
| 12 | f32 | footprintZ | world units along z |
| 16 | f32 | height | the model's height (`MODEL_KNOWN`) |
| 20 | f32 | radius | the model's radius (`MODEL_KNOWN`) |
| 24 | u32 | iconType | its record in the icon type table (0: the engine's default) |
| 28 | u32 | techLevel | the definition's `customParams.techlevel` as a whole number (BAR: 1, 2 or 3; 0 when the definition gives none) |
| 32 | char[32] | name | the definition's name, e.g. `armcom` |
| 64 | char[96] | model | the model file name as the definition gives it |
| 160 | char[48] ×2 | textures | the model's two texture names (`MODEL_KNOWN`) |
<!-- end generated -->

The engine loads a definition's model when its first unit is created. The engine side fills `height`, `radius` and `textures` (and sets `MODEL_KNOWN`) in the same simulation frame in which that unit first appears in a frame slot, before the slot is published, so a reader that reads the table when its sequence changes always has the size of every unit it is drawing. Definitions whose model was loaded before the block existed are complete from the start.

**Team record (64 bytes).**

<!-- generated: TeamRecord (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | id | team id (the `team` of unit records) |
| 4 | u32 | allyTeam | the team's ally team |
| 8 | u32 | colour | `r \| g << 8 \| b << 16 \| a << 24`, the engine's current team colour |
| 12 | u32 | flags | bit 0 `PRESENT`; bit 1 `GAIA`; bit 2 `AI`: an AI plays it; bit 31 `TRUNCATED`: a string was cut |
| 16–31 | | reserved | |
| 32 | char[32] | name | the AI's name if an AI plays the team, else its leading player's name; `Gaia` for Gaia |
<!-- end generated -->

Team colours can be changed by Lua during the game (BAR's own palette); the engine side compares them once per simulation frame and rewrites the table when one changed.

## Playback : request and status (32 bytes each)

**Request (32 bytes, written by the renderer):**

<!-- generated: PlaybackRequest (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | f32 | speed | wanted speed factor (1 = game speed); 0 = leave unchanged |
| 8 | u32 | paused | 1 pause, 0 run |
| 12–31 | | reserved | |
<!-- end generated -->

**Status (32 bytes, written by the engine side):**

<!-- generated: PlaybackStatus (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | i32 | frame | the simulation frame |
| 8 | f32 | speedFactor | the speed the simulation runs at |
| 12 | f32 | wantedSpeed | the speed asked for |
| 16 | u32 | paused | 1 paused, 0 running |
| 20 | u32 | requestSequence | the last request applied |
| 24 | u32 | epoch | the seek epoch: one more whenever time does not follow on |
| 28 | u32 | epochPublish | the header's `publishCount` of the epoch's first frame |
<!-- end generated -->

The engine side looks at the request on every draw tick of the engine's loop (the event client's `Update`, which also runs while the game is paused, unlike `GameFramePost`). A new complete request is applied through the engine's own unsynced commands, exactly as a widget's `Spring.SendCommands` would: `setspeed <speed>` when it differs from the wanted speed, `pause 1`/`pause 0` when it differs from the paused state as the client sees it (`gs->paused`, or the client's own `game->paused`: in a replay the demo server pauses by itself and never sets `gs->paused`, and it toggles on every pause message, so the engine side only sends one when the state should change). In a replay these go to the local demo server, which changes the playback speed; nothing in the simulation changes (checked: the replays' checksums with speed and pause changes during the run). The status is rewritten whenever one of its fields changes. A speed above the replay's own maximum (the game's `MaxSpeed`, 20 in BAR's replays) first raises the maximum to it (`setmaxspeed <speed>`, which the local viewer of a replay may send as its host), so that a seek runs as fast as the machine allows. The simulation runs at most as fast as the machine allows (`speedFactor` below `wantedSpeed`).

**The time base.** A source publishes with its frames what time it is: the frame (the slot's `frame`), the speed (`speedFactor`: game time per wall time; the player writes 0 while paused), `paused`, and the seek `epoch`. Rules for a source: the epoch goes up by exactly one, and only together with a frame that does not follow the last one published (a seek, a restart, a jump or a step while paused, the same frame again); the status with the new `epoch` and `epochPublish` (the `publishCount` that frame will have) is written before anything of that frame (its events carry the new epoch) and before the frame slot is published. The engine side: `GameFramePost` calls `Block::NextFrame(frame)` first, which begins an epoch when the frame is not the last published plus one, and then publishes the status; the status is otherwise rewritten on the draw tick as before. Rule for a reader: copy the latest frame slot (publish number `n`), then read the status: the frame's epoch is `epoch` if `n ≥ epochPublish`, else `epoch − 1`. A frame of a new epoch is drawn as it is, and what the reader carries from frame to frame (interpolation, effects, fog blending, requests' answers) starts afresh; within an epoch, the time drawn runs at `speedFactor` (not at all while `paused`) between the frames read. Events whose `epoch` is not the frame's are of the time before (published before a seek, read after it).

## Assets : request (256 bytes) and response (32 bytes)

A renderer asks for the bytes of one path at a time:

<!-- generated: AssetRequest (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | releasedSequence | the renderer has copied the answer to this request: its bytes may be freed; written alone (one atomic store), outside the sequence lock |
| 8–15 | | reserved | |
| 16 | char[240] | path | a path in the engine's virtual file system, as the engine names it (`maps/<name>.smf`, `objects3d/<model>.s3o`, `unittextures/<name>.dds`) |
<!-- end generated -->

<!-- generated: AssetResponse (interface/src/definition; do not edit) -->
| Offset | Type | Field | Meaning |
| ---: | --- | --- | --- |
| 0 | u32 | sequence | odd while being written |
| 4 | u32 | requestSequence | the request this answers |
| 8 | u32 | status | `AssetStatus` |
| 12 | u32 | byteLength | the bytes' length |
| 16 | i64 | dataOffset | where the bytes are, in bytes from the start of the block (they are outside it, in the engine's memory; the offset can be negative); valid until the next request is answered |
| 24–31 | | reserved | |
<!-- end generated -->

The engine side answers on its next draw tick, reading the file from the game's archives only (`SPRING_VFS_ZIP`: the game, the map and the engine's base archives; never the raw disk), so the engine's file system decides which archive wins, straight into one buffer. The bytes stay valid until the renderer sets `releasedSequence` to the request's sequence or the next request is answered, whichever comes first; the engine side then frees them (on its next draw tick). The reader copies them out, then releases them. A wasm renderer that cannot see the engine's memory has them copied in by its glue, like frames. Reading happens on the engine's thread: a large file costs the simulation that much time once.

## Concurrency: sequence locks, double-buffered (pieces: one lock per unit)

One writer per record, any number of readers, no locks held across threads, no thread assumed.

Writer (engine side, once per simulation frame, in `GameFramePost`): pick slot `publishCount mod 2` (the one readers are not directed to); make its sequence odd; write frame, records, count; make the sequence even (release); increment `publishCount` (release). The camera echo is written the same way.

Reader (any thread or process, any rate):

1. `n = load(publishCount)`; if 0, nothing yet. Slot `= (n − 1) mod 2`.
2. `s1 = load(slot.sequence)`; if odd, retry.
3. Copy out `frame`, `unitCount` and the records it needs.
4. `s2 = load(slot.sequence)`; if `s2 ≠ s1`, discard the copy and retry.

Because the writer always writes the other slot, step 3 is only disturbed if the writer publishes two frames during one read (a reader slower than two simulation frames). The renderer copies the records into its own arrays (`FrameCopy`) inside the lock, and only applies them after the check; it gives up after 4 tries and draws the previous frame.

Piece entries are not double-buffered: each unit's entry and records are written in place under the entry's own sequence (see "Pieces"); a reader retries a unit whose sequence changed while it copied.

The camera input record follows the same rule with the roles swapped: the renderer writes, the engine side reads (`sequence` unchanged since its last read means "no new camera").

## Reading it from other renderers

- **JavaScript, same memory (the renderer).** Typed-array views on the engine's `WebAssembly.Memory.buffer` at the block's offset; nothing is copied through `postMessage` per frame. Shared wasm memory never detaches when it grows: a view made on the buffer of the moment stays valid for the block, which never moves; `memory.buffer` read after the block exists is long enough.
- **A renderer in its own wasm module, by copy.** Its memory is separate, so per frame something copies the slot into it: from JavaScript, `new Uint8Array(rendererMemory.buffer, dst, n).set(new Uint8Array(engineMemory.buffer, blockAddress + slotOffset, n))` with `n = 32 + 32 · unitCount` (one contiguous range: the slot header and its records), then the sequence check on the engine side's slot, then the renderer applies its copy. At 5,000 units that is 160 KB per simulation frame, about 4.8 MB/s at 30 Hz, far below a 30 MB/s budget. The heightmap is copied once, then the rectangles the terrain log names. The camera goes the other way in 64 bytes. In C or Rust the record layout is the struct in `RenderInterfaceLayout.h`.
- **Native, from a file.** A dump of the block (or of each slot) reads the same, since offsets are relative.

Features, by copy: the feature table is copied whole once, then the slots the Feature events name; the feature definition table like the other tables.

Shots, by copy: the projectile table is copied like the piece directory (each slot's sequence below `slotsInUse`, the slot only if it changed); the event ring as the range `[next, written)`, followed by the check of `reserved`.

Pieces, by copy: the copying glue reads the sequence of each live unit's piece entry (4 bytes each), and copies the entry and its `16 · pieceCount` record bytes only for units whose sequence changed since it last copied them, checking the sequence again afterwards.

What would make that awkward:

- Every frame is a **full list** of units, not a delta: a copying renderer copies all records each frame (fine at these sizes, see above; an incremental feed would change this).
- The locator's `blockAddress` is a **64-bit absolute address** in the engine's memory; JavaScript gets it as a `BigInt` (converted with `Number()`, exact below 2^53). A wasm32 renderer cannot hold a pointer into a wasm64 engine at all: it must be handed copies, never addresses.
- The sequence check needs **atomic 32-bit loads of the engine's memory**. JavaScript has `Atomics.load`; a second wasm module cannot load from another module's memory without multi-memory, so the check has to be done by the glue that copies.
- `CREATED`/`DESTROYED` flags assume **every frame is seen**; a reader that skips frames has to diff ids. The event ring carries battle events only; unit creation and destruction could join it.
- Unit positions are full `f32` (pieces, orientations and fractions are quantised).

## Possible next fields

Candidates for a later version, not decided:

1. **Unit events** in the ring: created, destroyed, damaged (with the damage), so that a reader that skips frames needs no id diffing; and the **weapon's piece** a shot leaves from (the exporter only has the muzzle position).
2. **Feature pieces**: the engine never animates a feature's model (`CFeature`: "still never animated"), so wrecks in their rest pose are what it draws; only Lua could move a feature's pieces. Reclaim and resurrection progress.
3. **Unit state beyond position:** cloaked/visible flags, stunned (EMP), the build progress of what a factory builds.
4. **Line of sight:** one ally team at a time is carried; more at once, and ghosts of buildings destroyed out of sight (the engine keeps them in its unsynced drawer, not in the simulation) are not carried.
5. **Back channels:** commands, next to the camera, playback, view, details and orders records.
6. **Messages:** chat, map marks and pings (engine messages), players' cameras (BAR's Lua messages).
7. **Assets:** several requests in flight. Loading a game's models one file at a time costs one engine draw tick per file.
