# The render interface: a guide

The render interface is the contract between the engine side and every renderer. This guide explains its ideas and rules; the byte layout of every record is in the reference, [snapshot.md](snapshot.md), whose tables are generated from the single definition in `interface/src/definition/`. The version is 13.

## One block, offsets only

- The engine side publishes everything into **one block of memory**: a 256-byte header, the heightmap and the terrain log, two frame slots, the request and answer records, the tables, the projectile and feature slots and the event ring. Renderers read only this block; they never link engine code or read engine objects.
- **Offsets, not addresses.** Every location is a byte offset from the block's start, found through the header. No field holds an absolute address, so a copy of the block (in another module's memory, in a file, in a captured dump, in a recording) reads the same way. Where a region sits is not part of the contract: readers always use the header's offsets.
- **Fixed size, never moves.** The block is created at the first simulation frame (when every size is known) and keeps its size and place to the end of the game.
- Every field is 4 bytes, little-endian and naturally aligned; the block and each region start on 64 bytes. A 32-bit typed array indexes every field.
- **Written after every simulation frame**, from the engine's `GameFramePost`; requests are answered on the engine's draw tick, which also runs while the game is paused.
- **Full frames.** A frame slot holds every live unit (plus those removed since the last frame), not a delta, so a reader that skipped frames needs nothing it missed. `CREATED` and `DESTROYED` flags are exact only for a reader that sees every frame.

## The locator

The wasm module exports `bar_render_interface()`. It returns the address of a small static record: a magic number, the interface version, the block's address (0 until the block is complete) and its size. That is the only absolute address in the design. The header's `state` becomes `Running` last, after the heightmap, map description, lighting and ground are written.

## Sequence counters

The block has one writer per field and any number of readers, and nothing is ever held across threads. Consistency comes from **sequence counters** (`engine/render-interface/RenderInterfaceSequence.h`):

- The writer raises a sequence to odd, writes, and raises it to even; a reader copies when the sequence is even and different from the last it copied, then checks that it did not change during the copy, and otherwise tries again.
- **Frames are double-buffered.** The writer fills the slot `publishCount mod 2` and then raises `publishCount`; a reader takes the slot of the latest publish. A copy is disturbed only if the reader is slower than two simulation frames; the renderer gives up after four tries and draws its previous frame.
- **Pieces have a lock per unit.** Each unit's piece entry carries its own sequence; a reader keeps the last sequence it applied per unit and copies only units whose sequence changed. There is no delta stream to replay and no keyframe to wait for: a reader that starts mid-game or skipped frames is current at once (it never sees the values in between). Pieces are written before the frame slot, so after reading frame F the pool holds F or newer.
- **Projectile and feature slots** carry a sequence each and are written in place.
- **Tables** (unit definitions, teams, weapon, feature and icon definitions, team states, players, statistics, sound items) are a small header with a sequence, a count and the record size, followed by records by id. A reader copies a table only when its sequence changed: one atomic load per table per frame.

- **The terrain** is the heightmap region, always the current heights, and the **terrain log**, the rectangles rewritten since the start, in order, under one sequence. The engine reports each heightmap rectangle it changes (a weak call in `CReadMap::UpdateHeightMapSynced`, seam S29 in [seams.md](seams.md)); the exporter copies the frame's rectangles' heights in and logs them before it publishes the frame. A reader copies the rectangles logged since its last copy (the whole heightmap if the log no longer holds them all) and redraws only those ([snapshot.md](snapshot.md), "Terrain changes").

### Written once, or rewritten when something changes

| Kind | Regions |
| --- | --- |
| written once, before `Running` | map description, lighting, ground, weapon definitions, icon types, sound items |
| written whole before `Running`, then rewritten where the terrain changed, under the terrain log's sequence | heightmap (the log names the rectangles) |
| rewritten under the table's sequence when a value changes | unit definitions (model fields are filled in the frame a unit of that definition first appears), teams, feature definitions, team states, players (compared every 30 frames), team statistics (compared every 30 frames) |
| rewritten whole every frame | the builder list |
| appended | the event ring, the game event log |

Pieces are local values as the unit's script set them (translation and Euler angles relative to the parent piece, visibility), not model-space matrices: the engine computes those matrices lazily, and reading them would move synced work to another time. The exporter compares the pieces of units the engine marked as changed, plus every unit once in 16 frames, on the engine's worker threads.

## Events

- The **event ring** carries what happens at an instant: explosions, weapons fired, beams and lightning, feature changes, and sounds. Each record names its own frame, so a reader that skipped frames gets every event of those frames at once and draws each at its own time.
- Writing: a `reserved` counter is raised by the number of records, the records are written, then `written` is raised; the frame slot keeps `written` as of its frame. Reading: a reader keeps the index of the next event it wants, copies what the ring still holds, and after the copy checks `reserved` again to discard what was overwritten meanwhile. The gap between what it wanted and what the ring still held is the number of events it lost.
- **Feature events announce slot writes.** Every write of a feature slot is followed by a Feature event naming the feature, so a reader that kept up copies only the slots named; a reader that lost events reads every slot again.
- **Sound** is an event type too, not a region of its own: one order and one loss count with the explosions and shots it belongs to, and the recorder, the stream format and the epoch tagging apply unchanged. Readers skip event types they do not know.
- The **game event log** (commanders destroyed, first units of a tech level, nuclear launches, teams out) is a separate append-only log for the playback bar's markers. It keeps the first 4,096 events and counts the rest as lost.

## Requests and answers

The renderer and the engine side talk through pairs of records, each with a single writer and its own sequence; an unchanged sequence means "nothing new".

| Request (renderer writes) | Answer (engine side writes) | When answered |
| --- | --- | --- |
| camera in | camera echo: the last camera the engine side read | as it reads it |
| playback: speed, paused | playback status: frame, speed, paused, the request applied, the time base | next draw tick |
| asset: one path in the game's archives | status, length and where the bytes are | next draw tick; the bytes stay valid until the renderer releases them |
| view: one ally team, or none | that ally team's per-unit line-of-sight flags, a line-of-sight grid, radar errors | flags and radar every frame, the grid every 15 frames when it changed |
| details: one unit | health, experience, resources, what it builds, names, command queue and a factory's rally orders | next draw tick, then again every 10 frames while asked |
| orders: up to 64 units | each unit's command queue and rally orders, as of one frame, in one shared pool | next draw tick, then again every 10 frames while asked |

- The unit view asks for one unit's details; the order lines ask for the selection's orders, so a group's queues are current together (the details request stays one unit's).
- Playback requests are applied through the engine's own unsynced commands, exactly as a widget would send them (`setspeed`, `pause`, and `setmaxspeed` when a speed above the replay's maximum is asked for).
- Picking needs nothing from the engine: the renderer picks among the units it drew.
- In the recorded flow the stream player answers every request itself from the recording, writing the same records; see [recorded-stream.md](recorded-stream.md).

## Time base and seek epochs

The source says what time it is; the renderer does not infer it from when frames arrive.

- The playback status carries `frame`, `speedFactor` and `paused`, and a **seek epoch**: `epoch` goes up by exactly one whenever time does not follow on (the first frame published, a seek, a restart, a jump or step while paused, the same frame published again), and `epochPublish` is the `publishCount` of the epoch's first frame.
- A new epoch's status is written before its first frame is published. A reader that copies a frame slot with publish number `n` and then reads the status knows the frame's epoch: `epoch` if `n ≥ epochPublish`, else `epoch − 1`.
- Every event carries the epoch it was published in, so events published before a seek and read after it are known as of the time before.
- A frame of a new epoch is drawn as it is, and everything the renderer carries between frames (interpolation, effects, fog blending, open requests) starts afresh. Within an epoch, drawn time runs at `speedFactor`.
- A running engine begins an epoch only at its first frame (it seeks forward by running fast and never rewinds); the stream player begins one at every seek.

## Versioning

- There are **two numbers**, each defined once in `interface/src/definition/version.ts`:
  - **`LAYOUT_VERSION`** (13): the block's layout and meaning. It is in the block's header, so a raw recording, a stream manifest (`interfaceVersion`) and the conformance dump carry it, and recordings are keyed by it (`i13-f6-…`).
  - **`LIVE_VERSION`** (18): the locator and what lies beside the block for live play only, the command ring (15: its action and click messages and the engine's selection; 16: the request to LuaUI's data source and the answer ring; 17: the UI channel, LuaUI's drawn 2D panels as a draw list, and the ring's UI input message; 18: its key messages, which the engine applies as its own keyboard's, and the last pressed key's actions). It is in the locator, which nothing records; only the engine page checks it. It continues the numbers the locator carried before the two were split (13), so a page refuses an engine built before the split.
- **A reader refuses any other version.** The renderer's reader throws on a magic or layout version mismatch in the block's header; the stream player builds the block of the layout version the renderer reads itself, from recordings made through any; the encoder (`replay encode`) refuses a raw recording of another layout version; the engine page refuses a locator of another live version.
- Any change of the block's layout or meaning is a new layout version. Additions usually take reserved fields or go after existing regions, so most offsets stay put; the version rises all the same. The one exception is a free bit or reserved word whose 0 means what a reader made before assumed anyway (a unit's `STUNNED` and `CLOAKED`, a weapon's `damage` and `PARALYSER`, an explosion's `SEEN_BY_ALL`, the team states' `wind`): old readers and recordings stay right, so the version stays, and the raw recording's header says that the block has them (`RAW_ADDITIONS`), so that "no" can be told from "not recorded". A new layout version means every recording and the conformance dump (`tests/fixtures/conformance/cbb8.block.gz`) must be made again (see [pipeline.md](pipeline.md)).
- A change of the locator or of a live channel (a new kind of command message, a new channel beside the block) is a new live version. Nothing recorded changes, so nothing is recorded again; the engine page and the engine's web build go together.
- **Live channels stay out of the block.** The recorder copies the block's header and its recorded regions as they are, so a region in the block, even one never recorded, would change the header (its offset, the block's size) of every recording. A live channel lies beside the block, and the locator gives its address.
- There is **one fixture**, for the current layout version: `tests/fixtures/render-interface/v13-block.bin`, written by the C++ writer, checked byte for byte by `tests/unit/render-interface.bats`, read by the TypeScript reader's tests and reproduced by the test-only JavaScript writer (`tests/browser/pages/synthetic/block.test.mjs`). It is renamed and replaced at each layout version. The command ring's engine side has its own tests (`tests/unit/command-channel.bats`).
- Kept builds are keyed by the version they serve: the recorder (the wasm64 build for Node) by the layout version (`$BAR_WEB_ROOT/builds/i<layout version>/wasm64-node`), the web build by the live version (`$BAR_WEB_ROOT/builds/live<live version>/wasm64-web`).

## A new version

The layout is defined once, as TypeScript data in `interface/src/definition/` built with the helpers in `interface/src/schema.ts` (see [interface/README.md](../interface/README.md)). One file per topic, listed in `index.ts`, each in sections that become headings in the generated code; `block.ts` holds the block's dimensions and its regions in the order they lie. `interface/src/layout.ts` lays records out by C rules and refuses implicit padding or a wrong size; `validate.ts` checks names, flag sets and regions. The generator writes these files, which are committed so that the engine build, the bundles and the reference need no generator step and a review sees each language's change:

- `engine/render-interface/generated/RenderInterfaceLayout.h`: C++ structs with every size and offset `static_assert`ed;
- `engine/render-interface/generated/RenderInterfaceRegions.h`: the block's `Dimensions`, where each region lies (`PlaceRegions`) and the header's offsets from that;
- `engine/recorder/generated/RecorderRegions.h`: the tables and the regions a recording copies once or by their sequence;
- `renderer/ts/scene/src/reader/render-interface.generated.ts`: offsets for the readers and the stream's block writer (the stream package imports it from the scene's);
- the tables between `generated` markers in [snapshot.md](snapshot.md), the regions' table among them.

Any change of the block's layout or meaning is a new layout version, made in these steps (a live channel beside the block needs steps 1, 3 to 5 and its own tests, and raises `LIVE_VERSION` instead):

1. Change the definition where its topic is. A new field usually takes reserved space: a `reserved(n)` becomes the field and `reserved(n - 1)`. A new record, constant or flag set goes in its topic's section (a new topic gets a section, or a file listed in `index.ts`). A new region is one entry in `block.ts`: where it lies, its size and how a recording copies it; a new size of the block is one dimension there.
2. Raise `LAYOUT_VERSION` in `interface/src/definition/version.ts`.
3. `npm --prefix interface run generate`, then `npm --prefix interface run lint` and `npm --prefix interface test`. `scripts/check.sh` fails when a generated file is not current (`npm --prefix interface run check-generated`).
4. A new record needs a marker pair in `snapshot.md`; write its prose there by hand.
5. Engine side: write the values in the exporter (`engine/render-interface/`).
6. The fixture: set the value in `tests/fixtures/render-interface/block-driver.cpp`, add a check in `tests/unit/render-interface.bats` (it compiles a fixed list of sources: add a new file there), regenerate the fixture under the new version's name and update the paths in the tests that read it.
7. The synthetic writer (`tests/browser/pages/synthetic/block.mjs`) writes by field name, so a field needs only a value; a new region needs its place in `blockLayout`.
8. A new region in recordings: the stream's field lists in `renderer/ts/stream/src/block/block-layout.ts`, and its columns: a list in `format7/lists.ts` or a table in `format7/tables.ts`, described in [recorded-stream-7.md](recorded-stream-7.md) ("Adding a column").
9. The reader: typed values in `renderer/ts/scene/src/reader/*-records.ts` and an accessor in `interface-reader.ts` as needed.
10. Record again what must be recorded, capture the conformance dump again, run `scripts/check.sh`.

Hand-written still: the synthetic writer's placement, the stream's region lists, the region coder's schemas, the reader's accessors and the reference's prose.

## The exporter's rules

- The exporter (`engine/render-interface/`) is an unsynced engine event client that runs after all of the engine's own. It is started once by a weak-call seam at the end of loading; with nothing linked the call is skipped, and the setting `RenderInterface=0` turns it off.
- **It reads simulation state and never writes it**: plain reads of fields, never the engine's lazily updated functions (which would move synced work). It writes only its own memory and the log. Replay checksums and the sync test digest are the same with it as without it.
- It does a few unsynced things: on request, the engine's own playback commands and file reads from the game's archives; by setting, turning LuaUI off (`RenderInterfaceLuaUI=0`), skipping the engine's own world drawing and its draw-side updates, which a page that draws from the interface does not need (`RenderInterfaceDrawWorld=0`, seam S30), reading a replay's recorded lobby wait at once (`RenderInterfaceSkipLobby=1`: the engine's own `skip f1` before the first frame, which the demo server answers by handing out the recorded packets up to the first frame without waiting for their recorded times, the same packets in the same order) and quitting shortly after the game ends when LuaUI is off; and, to capture sounds, putting its own channels in place of the headless engine's silent audio channels.
- **Budget:** under 5 % of simulation time. The piece comparison and, above 512 units, the unit records run on the engine's worker threads, which are idle during `GameFramePost`.

## What it does not carry

Line of sight for more than one ally team at a time; ghosts of buildings destroyed out of sight; the growth of a crater over the engine's explosion lifetime (it appears whole when done); the weapon piece a shot leaves from; BAR's effect definitions (CEG); the map's emission, sky reflection and parallax textures (neither map of the test corpus sets them); the ground's shadow density (the renderer's shadows have the engine's default); reclaim and resurrection progress; cloak; damage as an event; per-unit kill, damage and shot counts (the engine keeps none); piece scale and matrices set from Lua; lighting and ground changes from Lua.
