# The recorded stream, format 7

A recording of a game as columns: every number has a name, and the numbers of one name lie together.
The files are few, and new data can be added without a new version. The reader is
`renderer/ts/stream/src/format7`; the player sees frames of the render interface. What is around the
stored files, from the recorder to the playback buffer, is in [recorded-stream.md](recorded-stream.md).

The writer is `tools/replay/src/encode/format7`, from the recorder's raw file (`replay encode`).
`replay publish` publishes one ([pipeline.md](pipeline.md)).

## What it is made to do

1. **Grow by names.** A name keeps its meaning for good. New data, and data with a changed meaning,
   gets a new name. A reader passes over the names it does not know, and gives a column that is not
   there its default. The version stays 7. Only a column marked `needed` stops a reader that does not
   know it: then the site was updated since.
2. **Seek with two files**: the chunk's and its world file.
3. **Few files, few requests**: one ordinary file for 8 seconds with everything in it, unpacked and
   cached by the browser as any other.
4. **Be written while the game runs.** A file is written once, when its seconds are over (a world file
   when they begin), and needs nothing of later ones. What is learned late is in the chunk it belongs
   to. The start file holds what is known before the first frame. The index's lists grow at their end.
5. **Not depend on the renderer's memory.** Columns have the format's own names and units. Where the
   render interface has a field is in one table of the reader (`tables.ts`, `lists.ts`,
   `start-tables.ts`). So a recording outlives the interface version it was made with: when the
   interface changes, the reader's tables change, and no recording is made again.

There is no prediction of movement: every stored change is the difference of recorded numbers.

## Choices of the writer

A reader depends on none of them, so each can be changed without a new version.

| Choice | Now | Where | What a reader sees |
| --- | --- | --- | --- |
| How exact the numbers are | what nobody can see at the closest zoom, neither in a still picture nor as a tremble | `approximation.ts` | each column says its own step |
| How long a chunk is | 8 seconds | `CHUNK_SECONDS` in `defaults.ts` | the index says each chunk's frames; at most 31 seconds, as a series has 32 bits for them |
| How many chunks share a world file | those of 64 seconds | `WORLD_CHUNKS` in `recording-writer.ts` | each chunk names its world file |
| The compressor | Brotli 9 | `compressor` of the writer | the index names the encoding |

A fifth is smaller: a value that moves is stored as the change of its step (second differences,
`steady.ts`). Plain differences are simpler and larger.

## Files

    manifest.json              the index
    start.bin.br               the game's tables, before the first frame
    heights.bin.br, heights-coarse.bin.br, assets.json   see recorded-stream.md
    chunks/000000.bin.br       8 seconds: everything that happens in them
    worlds/0000.bin.br         the features and the ground in full, once every 64 seconds

All but `manifest.json` and `assets.json` are served with the index's `encoding` as their
Content-Encoding, so the browser unpacks them. None is asked for in ranges.

The index is JSON. A reader ignores the fields it does not know, also those of a chunk. It holds
`format`, `formatVersion` 7, `replay`, `frames`, `chunkFrames`, `encoding`, `compressor`, `allyTeams`,
`heights` (`full` and `coarse`), `assets` (of `replay`, `fileName` and `sha256` are missing for a game
recorded live), and

- `start`: the start file. This and every other file is named as
  `{file, bytes, unpacked, sha256}`: `bytes` as it is stored, `unpacked` once the browser unpacked it,
  by which the player limits what it holds.
- `interfaceVersion`: what it was recorded through, for people.
- `columns`: the schema, a list of `{name, encoding, step?, needed?}`. A file refers to a column by its
  place in this list. The list is this recording's alone, and only grows while a game is recorded.
- `worlds`: the world files.
- `chunks`: the chunks' files in their order, each with its `firstFrame`, how many `frames` it has, and
  `world`, the place of its world file in `worlds`. Chunks need not be of one length: `chunkFrames` is
  for people.

A reader believes none of these numbers, nor the counts in the files: it refuses an index that does
not hold together (`index-check.ts`), counts above those of `limits.ts`, which a long game of 16
players stays far below, and a place outside the map or the block. So a damaged file ends in an error.

A chunk is read with its world file, which the chunks beside it share. A world file in each chunk
would save a request a minute and a second one after a jump, for about a seventh more bytes in a
large game.

The start file has the same form as the others. A reader makes the render interface's block from it
(`start.ts`, `block/new-block.ts`), with as much room as the recording says there is.

## Columns

A file is columns one after the other, and nothing else: the column's place in the schema, the count
of its values, the count of its bytes (all three varints), the bytes. A reader goes over the whole
file once, notes where each column lies, and unpacks a column when it is asked for its name. So a file
needs no list of what is in it, and what a player does not use (a side's view, the details) costs it
no work.

A name stands at most once in a file. The order of the columns means nothing. The writer puts those of
a kind beside each other, for they compress best so (`GROUPS` in `plans.ts`).

Values are 32 bits. An encoding is one or two words: how the values are made small (`signed`,
`delta`, or nothing), and how they are laid out (`varint`, `planes`, `runs`); see `encodings.ts`. A
column with a `step` holds whole numbers of it. Without one the 32 bits are the value.

Three shapes come back everywhere:

- **Table**: a row a thing, a column a field. Tables written over time have `<table>.frame`, the frame
  of the chunk each row is written in.
- **Series**, for what changes often: `<x>.seconds` says for each row in which seconds it changes,
  `<x>.frames` for each of those in which frames, `<x>.fields` for each of those which fields, a bit
  each. Then each field has a column of values, by row and then by frame.
- **Log**, for what changes seldom: `<x>.frame`, `<x>.row`, `<x>.value`.

A chunk begins with everything there is in its first frame, so it needs only its world file. The
player reads a chunk that way when it plays on, too.

## The columns

Every column may be missing, and then says of each row its default: 0, no, no text, nobody, or what
is given here. A table's column that would say only that is not written, and neither are the first
values of a log. Only `map.width`, `map.depth` and the `id` columns of the start file's tables must be
there.

Times are frames of the chunk, places elmos, angles turns, unless said otherwise. "Made" is the frame
of a row's first record counted from 1, 0 for what was there before the chunk; "gone" is the frame
after its last, 0 for what is there after the chunk.

**World file.** `features.*` is every feature at the start of the first chunk that names the file:
`id`, `type`, `team`, `flags`, `age` (frames from when it was written to that chunk's start), `x`, `y`, `z`, `qx` to `qw` (its orientation, 1 = 32767). Sorted
by `id`; the columns after `type` are in the order of the types. `ground.tile` lists the tiles of 32
by 32 heights that differ from the map's, `ground.height` how much each vertex does.

**Units.** A row is a unit's life in the chunk, sorted by type.

| Column | |
| --- | --- |
| `unit.id`, `unit.type`, `unit.pieces` | which, its definition, how many pieces its model has |
| `unit.made`, `unit.gone` | |
| `unit.team`, `unit.unfinished` | first values, each with a log of the same name |
| `unit.stunned`, `unit.cloaked` | the same way: its paralysis is above its health (not when only carried), it is cloaked. In the very frames they were |
| `unit.x`, `y`, `z`, `heading`, `tiltX`, `tiltZ` | first values |
| `unit.move.*` | the series of these six |
| `unit.health`, `unit.built`, `unit.condition.*` | of 1; the same way |

A value of `unit.move` or `unit.condition` is how the field's change differs from its change in the
frame before, which is 0 if it did not change then. The orientation is a turn about the vertical and
then a tilt about a level axis, given as that axis times the angle.

**Pieces.** A row is a piece of a life. Lives of one type and count lie together: all their first
pieces, then all their second ones. `piece.x` to `piece.turnZ` are the pose in the life's first frame,
`piece.flags` a first value and a log. The series `piece.pose` holds samples: between two samples the
pose goes in a straight line, and a value is the difference from the sample before.

**Shots.** `flying.*` are in flight at the chunk's start, `shot.*` are written in its frames,
`shot.gone.frame` and `shot.gone.slot` end them. `slot`, `weapon`, `kind`, `team`, `id`, `owner`,
`age` and `flown` (frames since the place was right and since it was fired), `flags`, `x` to `z`,
`vx` to `vz`, `ax` to `az` (elmos a frame). Sorted by weapon after `weapon`.

**Events.** `recent.*` are of the 60 frames before the chunk, for effects still to be seen, and the
explosions of a damage radius of 300 or more of the 500 before it, whose light burns longer.
`event.*` are of its own frames, and so are `sound.*`, the sounds. `type`, `what` (weapon or sound),
`kind`, `late`, `unit`, `team`, `duration`, `size`, `x` to `z`, `toX` to `toZ`; a sound's `flags`; and
`seenByAll` of an explosion: every player sees it, in sight or not. A recording that gives the
weapons' `damage` was made by a recorder that knows this too: there it is no where it is missing. In
an older one a player goes by the weapon. Sorted by `what` after it.

**Fresh wrecks.** `recentFeature.*` are the features made (`made`), gone (`gone`) or moved in the 60
frames before the chunk: `id`, `type`, `team`, `late` (frames before the chunk's start), `x` to `z`.
After a jump a wreck made just before still burns and smokes. Those of the chunk's own frames follow
from `feature.*`.

**Features.** `changed.*` differ at the chunk's start from the world file, `feature.*` are written in
its frames. The fields are the world file's. One that is gone has no `flags`.

**Ground.** `ground.changed.tile` and `ground.changed.height` are the tiles that differ at the
chunk's start from the world file. `dig.frame`, `dig.x`, `dig.z`, `dig.width`, `dig.depth` are
rectangles of vertices rewritten in its frames, `dig.height` how much each vertex changes.

**Lists**: `builder`, `team`, `player`, `statistics`. A row is an entry's life in the list, with
`made`, `gone`, first values and the series `<list>.now` of new values. The fields are in `lists.ts`.

**Wind.** `wind.frame`, `wind.x`, `wind.y`, `wind.z`: its direction times its strength (the game's
`GetWind`) from that frame on, the first row in frame 0. It turns slowly all the time, so there is a
row only when it is more than 1 off from the last row's (`wind` in `approximation.ts`; a strong wind
is about 20). None is no wind known.

**Types that change.** `<table>.changed.*` are the rows of the start file's tables that became
different since the first frame (a unit type's model is loaded when the first one is seen), all up to
the chunk's end: `frame` (of the recording), `id`, and the table's fields, a whole row each time.

**Marks.** `mark.*` is what the playback bar marks, all of it up to the chunk's end.

**View.** What each side sees: `seen.frame`, `seen.team`, `seen.unit`, `seen.flags`;
`grid.frame`, `grid.team`, `grid.cells`, the cells as what differs from the side's grid before; and
`contact.*`, the radar contacts, rows like units with the error `x`, `y`, `z` and `contact.move`. In
`seen.frame` and `grid.frame` 0 is the state at the chunk's start and frames count from 1.

**Details.** `detail.*` is a list like the others, a row a unit: `detail.unit` and the fields of
`DETAIL_FIELDS` in `details.ts`. The orders are kept as what becomes of them. `orders.row` is the unit
and `orders.frame` when; then `orders.done` are gone from the front, `orders.kept` of the rest stay,
and `orders.added` follow. Those are the rows of `order.*`: `what`, `options`, `numbers` (how many
the order has) and the numbers, `x`, `y`, `z` and then `p3`, `p4` for an order at a place, `p0` to
`p4` for another. Sorted by `what`.
`type.*` is what the unit types met up to the chunk's end are called: `type.id`, and for each of
`type.name`, `type.tooltip` and `type.picture` the bytes of UTF-8 in a row, with how many each type
has in `.size`.

## The start file

**Sizes**, one value each. `game.units`: unit ids are below it (32000). `game.features`: feature ids
are below it (32000). `game.shots`: a shot's `slot` is below it (16384). `game.players`: rows of the
player list (256). `map.width`, `map.depth`: heights along x and z, one more than squares.
`map.squareSize`: elmos between them (8). `sight.width`, `sight.depth`, `sight.cell`: the cells of a
side's grid along x and z, and elmos per cell.

**Tables of types.** A row for each that is there, `<table>.id` is what other columns call it, and
`<table>.ids` how many ids there can be (one more than the highest). Texts are UTF-8: `<name>.size`
has the bytes of each row's, `<name>` all of them in a row. Yes or no is 1 or 0. A colour in one
number is `r | g << 8 | b << 16 | a << 24`; `R`, `G`, `B` at the end of a name are its parts from 0 to
1.

| Table | Columns |
| --- | --- |
| `unitType` | `name`, `model` (file), `texture0`, `texture1`, `modelKnown` (then `height`, `radius` and the textures are right), `canFly`, `building`, `commander`, `footprintX`, `footprintZ` (elmos), `height`, `radius`, `icon` (an id), `techLevel` |
| `teamInfo` | `name`, `side` (its ally team), `colour`, `gaia`, `ai` |
| `weaponType` | `name`, `model`, `hasModel`, `kind`, `colour`, `size`, `thickness`, `damageRadius`, `range`, `harmless`, `nuclear`, `damage` (the highest of what it does to the armour classes, 0: none, or not known; a paralyser's is paralysis), `paralyser` (it only paralyses; a player goes by the weapon's name where `damage` is 0) |
| `featureType` | `name`, `model`, `texture0`, `texture1`, `modelKnown`, `tree`, `treeType`, `notDrawn`, `footprintX`, `footprintZ`, `height`, `radius` |
| `icon` | `name`, `bitmap`, `size` (1), `distance` (1), `drawOrder`, `radiusAdjust`, `u0`, `v0`, `u1`, `v1` |
| `soundType` | `name`, `file`, `placed` (heard from its place), `gain` (1), `gainMod`, `pitch` (1), `pitchMod`, `rolloff` (1), `farthest` (elmos, 0: no limit), `priority`, `atOnce` (16) |

**One row each.** `map.*`: `name`, `file`, `water`, `void` (below 0 is nothing), `lowest`, `highest`,
the water's `surface` and `plane` colours. `light.*`, for models: `sunX` to `sunZ` (towards the sun),
`ambient`, `diffuse`, `specular` colours, `exponent`. `groundLook.*`: `ambient`, `diffuse`, `specular`
colours, `splatScale0` to `3` (repeats an elmo), `splatStrength0` to `3`, and the textures' files
`detail`, `splatWeights`, `splatNormals0` to `3`, `normals`, `highlights`, with `alphaIsColour` for the
splats' normals. `water.*`: `known` (the map says how its water looks), `absorb`, `base`, `deepest`
and `specular` colours, `surfaceAlpha`, `ambientFactor`, `specularFactor`, `specularPower`,
`fresnelMin`, `fresnelMax`, `fresnelPower`.

## Numbers that stand for things

They are the format's for good, whatever the render interface calls them later (`numbers.test.ts`).

- `kind` of a weapon or shot: 1 cannon, 2 bomb, 3 laser, 4 pulse, 5 missile, 6 rocket that rises first,
  7 torpedo, 8 flame, 9 fireball, 10 beam, 11 lightning, 12 debris, 13 other.
- `type` of an event: 1 explosion, 2 shot fired, 3 beam, 5 sound. 4 is not stored: a reader makes these
  events of the features written.
- `kind` of a sound: 1 the battle, 2 other things in the game, 3 a unit's answer, 4 the interface.
- `flags` of a shot: 1 there, 2 corrected. Of a feature: 1 there. Of a piece: 1 hidden, 2 out of range.
  Of a sound: 1 heard from its place, 2 only while its place is in the picture.
- `builder.action`: 1 build, 2 repair, 3 reclaim, 4 resurrect, 5 capture, 6 terraform.
  `builder.targetType`: 0 a place, 1 a unit, 2 a feature.
- `team.flags`: 1 there, 2 out of the game. `statistics.flags`: 1 there. `player.flags`: 1 there, 2
  spectator, 4 connected, 8 of the game rather than the viewer, 16 out of sync, the highest
  bit a name that was cut.
- `player.name0` to `player.name7` are the name's UTF-8, four bytes in a number, the first the lowest.
- `mark.kind`: 1 a commander died, 2 a side's first unit of tech level 2, 3 of tech level 3, 4 a nuclear
  launch, 5 a team is out, 6 a side is out.
- `seen.flags`: 1 in sight, 2 on radar, 4 seen before, 8 on radar ever since, 16 leaves a ghost.
  `grid.cells`: 1 in sight, 2 in sight from the air, 4 radar, 8 sonar.
- `detail.flags`: 1 being built, 2 stunned, 4 cloaked, 8 a factory, 16 a builder. `detail.status`: 1
  there, 2 no such unit.

## Unit bars in the details track

The details sample every ten simulation frames. The watch page reads paralyse damage as a
fraction of maximum health, including partial paralysis and damage over the stun threshold.
The per-frame stun flag still takes effect immediately.

Three optional fields follow the rally fields in `DETAIL_FIELDS`. Their defaults are all zero.

- `detail.shieldPercent` is the enabled shield's charge in whole percent. Empty, disabled and
  full shields have no bar.
- `detail.reloadFrom` and `detail.reloadUntil` are the signed start and ready frames of the
  slowest weapon's reload. Its definition must take over five seconds to reload. A start can
  be negative. A zero ready frame means no reload. The renderer fills the bar between these
  frames and hides it when the weapon is ready.

The same fields under `detail.now` carry changes. Older recordings without these columns
still have the paralyse damage. A new recording uses three previously reserved words in
`DetailsAnswer`, keeping the size and the command offsets unchanged.

## What older recorders do not say

`unit.stunned`, `unit.cloaked`, `seenByAll`, `wind.*`, `weaponType.damage` and `weaponType.paralyser`
come from recorders whose raw file says that it has them (its `additions`, see
[recorded-stream.md](recorded-stream.md)). A recording from an older raw file, or one that was made
from a recording of an older format, has none of these columns and plays without them. The frame flags then give no cloak or stun information.
The player can still use the details track for paralysis and recognises the paralysers and great
explosions by their names.

## Adding a column

1. Take a name that was never used and write its meaning, unit and default here.
2. Write it. What changes gets its own series or log, so that no reader of the old ones is misled. A
   new field of a series goes at the end of its list: the bits of the others stay.
3. Read it with its default for the recordings that do not have it.
4. Mark it `needed` only if a picture without it would be wrong rather than poorer.
