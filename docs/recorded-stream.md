# Recorded render streams

A second way to feed the renderers: the render interface's frames recorded once, offline, and played back in a page with no simulation. It serves phones (Safari has no 64-bit WebAssembly memory, and phones lack the memory for the engine) and anyone who only wants to watch. Both flows fill the same render interface block, so a renderer cannot tell them apart (see [architecture.md](architecture.md)).

This describes stored format 6. Replays are published in [format 7](recorded-stream-7.md), which shares the raw recording, the player, the playback buffer and all that is around them.

Versions: stored format 6, which also reads 5 (chunk format 4, view and details tracks 2, sound track 1, terrain track 1, header 2, height files 1), raw recording 2, render interface 13. Code: `engine/recorder/` (recorder), `tools/replay/src/encode/` (encoder, `replay encode`), `renderer/ts/stream/` (decoder, player, playback buffer), `pages/player/watch/` (the watch page), `pages/player/sound/` (sound), `tools/replay/src/record/` (`replay record`), `scripts/renderer-page.sh stream`. Publishing a replay as a folder is described in [pipeline.md](pipeline.md).

## Overview

```
replay.sdfz ─▶ engine (native, or wasm64 under Node; uncapped speed, exporter on)
               └─ recorder: after every published frame, the bytes a copying renderer
                  would read, as patches, and what the exporter would answer on request
                  for every ally team and unit, as track entries ─▶ raw.gz
raw ─▶ replay encode (both tiers; reads the raw file as it is written) ─▶ recording directory:
               manifest.json                  identity, encoding, the list of chunks
               header.bin.br                  the block before any frame, table changes, names
               heights.bin.br                 the map's heights, 16 bits each (not in the lossless tier)
               heights-coarse.bin.br          every 4th of them each way, for the first picture
               chunks/NNNNNN.bin.br           8 s of game time, in 1 s segments
               chunks/NNNNNN.view.bin.br      every ally team's view in those 8 s
               chunks/NNNNNN.details.bin.br   every unit's details in those 8 s
               chunks/NNNNNN.sound.bin.br     the Sound events of those 8 s
               chunks/NNNNNN.terrain.bin.br   the ground at their start and its changes, where it changed
       ─▶ replay assets ─▶ assets.json (the game's and the map's files it needs, by hash)
page: playback buffer and decoder (worker) ─ frame packets ─▶ player (page thread):
      writes the one block (an ordinary ArrayBuffer) ─▶ the renderer and the interface
```

## The raw recording (raw version 2)

What the recorder writes is not the delivery format; it is the exact input for any later encoding, kept so that encodings can be redone without running the engine. The encoder reads only raw version 2 and only this repository's interface layout version, and refuses any other file.

- A 32-byte header: magic `BRRW`, the raw version, the block's **interface version** (its layout version), the block's size, and its **additions** (`RAW_ADDITIONS`; 0 in older files): 1 when the block also says which units are stunned or cloaked, the weapons' damage and which paralyse, which explosions all players see, and the wind. Format 6 has no place for these: its encoder sets them to 0 (`encode/additions.ts`), so its recordings are the same with and without.
- One record per published frame: a 16-byte header (the record's length, the frame, the number of patches, the number of track entries), the patches (block offset, length, bytes; all multiples of 4), then the track entries (kind, key, length, bytes padded to 4).
- **Patches** (`RecorderBlockDiff.cpp`): the first record holds the header, the heightmap, the terrain log's header, the feature table and the regions written once; each later record holds the header's publish count, the frame slot, every table whose sequence changed, every region rewritten under its own sequence that changed, the piece entries and records of units whose entry changed, the projectile table's header and changed slots, the event ring's header and new events, the feature slots that new Feature events name, and, when the terrain log grew, its header, its new records and the rows of the heightmap they name. Which regions are tables, copied once or by their sequence is generated from the interface's definition (`engine/recorder/generated/RecorderRegions.h`, from each region's `recording` in `interface/src/definition/block.ts`).

  | Copied | Regions |
  | --- | --- |
  | once | map description, lighting, ground record, the view's status |
  | when the table's sequence changed | unit definitions, teams, weapon definitions, feature definitions, icon types, sound items |
  | when the region's sequence changed | builders at work, team states, players, team statistics, game events |
  | not at all | camera, playback, asset channel, view request and view, details request and answer, orders request and answer (the renderer's conversation with an engine; the player answers it itself) |

- **Track entries** (`RecorderTracks.h`, `RecorderOnRequest.cpp`): what the exporter writes only on request, taken for **every ally team and every unit** after the exporter published, with the exporter's own functions and the same plain reads; nothing in the exporter or what it publishes changes. An entry is stored only when it differs from the last one stored for its key.

  | Kind | Key | Bytes | When |
  | --- | --- | --- | --- |
  | 1 view flags | ally team | (unit id, flags) pairs for the units whose byte changed | every frame |
  | 2 view grid | ally team | the line-of-sight grid's cells | every 15 frames, if it changed |
  | 3 view radar | ally team | the radar contacts' position errors | every frame, if the list changed |
  | 4 details | unit id | a details answer from `status` to before the names, then its commands and a factory's rally orders | every 10 frames, if it changed |
  | 5 definition names | unit definition | human name, tooltip, build picture | the first time a unit of it is seen |

- Applied in order to a zeroed buffer of the block's size, the patches give a block that reads like the engine's.
- The recording ends at the game's end (`GameOver`). A file name ending in `.gz` is written through zlib by the recorder itself (gzip level 1, on a writer thread of its own that takes up to 64 MiB of frames from the simulation thread): a whole 8v8 is tens of GB uncompressed, and a pipe to a compressor does not work under Emscripten's `NODERAWFS`. A native build could write into a FIFO for `zstd -1` in its own process (`raw.zst`, which the encoder still reads); the recording runs no native build now.
- Settings of the recorder for a recording run without LuaUI: `BarChecksumFile` (each frame's sync checksum, the value `Spring.GetPrevFrameSyncChecksum` gives), `BarRecordSpeed` (the speed, set before frame 0, speed control off), `BarRecordQuitFrames` (quit that many frames after game over). A recorder that joins a running game sets `BarRecordCatchUp` instead of a speed: no sleep after a frame while more than a second of the game waits (off by default, wasm builds only).
- **Native and wasm.** A native `spring-headless` with the exporter and the recorder linked in (the series' module hook, `-DRECOIL_EXTRA_MODULES=engine`) recorded the same stream as the wasm build except for the players region's entry of the local watching client (its own measured CPU use and ping), which `--stable-players` removes: published folders were byte-identical whichever build recorded (checked on the 1v1 and both 8v8s). The replay tool records with the wasm build only.

## The stored format (version 6)

The stored form is its own format, made to compress, not the render interface's layout: columns by field, each field quantised as the recording's tier says, stored only when it changed, as its residual from a prediction, and ordered by unit within each second. The decoder gives the interface's records back; only the coders (`unit-coder.ts`, `piece-coder.ts`, `region-coder.ts`) know a field's meaning.

### Files

| File | Content |
| --- | --- |
| `manifest.json` | format name and version, **interface version**, the replay's identity (id from the demo header, file name and SHA-256, engine and game version, map), frame range and frames per second (30), chunk length (240 frames), segment length (30 frames), the **tier** and its **quantisation**, the compressor and the `Content-Encoding`, ally teams, the tracks it has (`view`, `details`, `sound`), the header file, `heights` (the map's height files, `full` and `coarse`; none in the lossless tier, whose header keeps the exact heights), `assets` (the asset list), and the chunk list: file, first frame, frames, bytes, SHA-256, and its track files |
| `header.bin.br` | the block's static parts as patches (header, regions written once, the heightmap only where the manifest names no height files, the six tables, the feature table at the start, the projectile table's, event ring's and terrain log's headers), every later change of a table record (frame, table, record, bytes), and each unit definition's names |
| `heights.bin.br`, `heights-coarse.bin.br` | the map's heights and every 4th of them each way (see "Height files"); published in the shared content folder, named by hash |
| `chunks/NNNNNN.bin.br` | one chunk per 8 s of game time |
| `chunks/NNNNNN.view.bin.br`, `.details.bin.br`, `.sound.bin.br` | the chunk's tracks, each decodable on its own and fetched only while used |
| `chunks/NNNNNN.terrain.bin.br` | the chunk's terrain track: the ground at its start and its changes; only where the ground differs from the header's or changes, always fetched with the chunk |
| `assets.json` | the files a viewer reads besides the recording: `game`, `map`, and `files` (path, URL in the content store relative to it, stored bytes, group: `models`, `interface`, `map`, `ground`, `sounds`; sounds also say how often they play) |

Files are stored compressed (Brotli 9 by default), with the encoding as a file extension (`.br`, `.zst`). The server sends them with `Content-Encoding`, so the browser decodes them itself, and with `Cache-Control: immutable`: their names and hashes are in the manifest and a new recording is a new directory. Chunk files rather than one file with range requests: one small request per 8 s, a `Content-Encoding` per file, and caching that works on any static host.

### Height files (version 1)

The map's heights are most of a header (Supreme Isthmus, 1537 by 1537 vertices: 4,277 KB of a 4,390 KB header as float32 with Brotli), are the same for every replay on the map and are not needed in full for the first picture. So the full and thin tiers keep them out of the header in two files of their own (`renderer/ts/stream/src/format/heights.ts`, `tools/replay/src/encode/height-files.ts`):

- **Layout:** nine 32-bit words (magic `BRHH`, version, the map's width and height in vertices, the stride between samples, the grid's width and height, then the offset and the step as float32) and one little-endian int16 per sample.
- **Quantised over the map's own range:** height = offset + level × step, the offset the lowest height and the step (highest − lowest) / 65535: under 6 mm on that map, below a terrain track's 1/32 elmo. A flat map has step 0.
- **Plane predictor:** each level is stored as its difference from left + up − up-left (the left one in the first row, the one above in the first column), wrapped to 16 bits, so a slope costs almost nothing; then Brotli at quality 11. On Supreme Isthmus: 1,265 KB.
- **The coarse file** holds every 4th vertex each way, the last row and column always, on the same offset and step: 137 KB. A player expands it bilinearly into the map's grid; the samples are exact, cliffs between them are off by up to the height of the cliff.
- **Shared:** the publisher moves both into `content/sha256/<xx>/<sha256>.br`, named by the hash of their stored bytes, and the manifest names them relative to itself, so every replay on the map names the same two files and a browser keeps them for all of them.

The terrain track's heights are differences from the heights the header gives (see "The terrain track"); in a recording with height files those are the full file's.

### Tiers: what each field keeps

`tools/replay/src/encode/tiers.ts`. The quantisation is written into the manifest and into every chunk's header, so a decoder needs nothing else.

| Field | lossless | full (default) | thin (phones) |
| --- | --- | --- | --- |
| unit position | float bits | 1/16 elmo | 1/4 elmo |
| unit orientation (4 × i16 in 1/32767) | exact | 4 low bits dropped | 7 bits dropped |
| health, build progress (u16 in 1/65535) | exact | 6 low bits dropped (0 stays 0, a living unit stays above 0, full stays full) | 8 bits dropped |
| piece translations and angles | exact | exact | exact |
| definition, team, flags; projectiles, events, features, regions | exact | exact | exact |
| details' floats | exact | health 1/16, experience 1/4096, resources 1/1024, progress 1/65536 | as full |
| radar contacts' errors | exact | 1/16 elmo | 1/16 elmo |

The steps are chosen from what a viewer can see. A lower record rate (fewer frames, interpolated) was measured and does not pay: the frames that remain cost more to compress.

### A chunk (chunk format 4)

A chunk holds frames `[firstFrame, firstFrame + 240)`. It starts with the full state at its first frame and then stores, frame by frame, what changed. It is cut into **segments** of 30 frames (1 s); the coders' state carries over between segments, so a reader needs only the chunk's start and the segment it is in, never the whole decoded chunk. Layout: `u32 n`, `n` header words (magic `BRSC`, version, first frame, frames, segment frames, the word counts of a unit, piece, projectile, event and feature record, the ten quantisation words), then per segment `u32 byteLength` and its bytes: the counts as varints, then every column (`chunk-columns.ts`, in a fixed order), each as four byte planes. The chunk is compressed as a whole.

- **Values** (`predictor.ts`): a field is quantised to an integer; a value equal to the one held (or within the tier's dead zone of it) is not stored; a changed one is stored as its residual from its prediction (the value held plus its last step: a unit driving, a turret turning or a rotor spinning stores zeros). Angles wrap around a turn.
- **Units** (`unit-coder.ts`): frame by frame only the ids; per unit and field (definition, team and flags as XOR; x, y, z; the orientation's four components; health; build progress) the values it stored in the segment, **by unit for the whole segment** (`segment-series.ts`): a mask of the frames that stored a value, then the values. A unit walking for a second gives one run of values much like another unit's of the same kind, which is what the compressor finds. A unit's last record forgets it; an id used again starts afresh.
- **Pieces** (`piece-coder.ts`): frame by frame the units whose pieces the engine wrote; the six values and the flags of every piece by unit for the segment, as for units. Steps are predicted only for pieces written in consecutive frames.
- **Regions** (`region-coder.ts`: builders, team states, players, statistics, game events): each write's header XOR the previous one; each record matched with the previous write's record of the same key, its changed words as the difference of their bits.
- **Projectiles, events, features:** exact, frame by frame; the 60 frames of events before the chunk, for a seek; the feature slots that differ from the header's table.

The coders know the current record sizes (8 words a unit, 4 a piece) and refuse a chunk of other sizes. An interface version that changes a unit or piece record needs new coders and a new chunk format; one that adds a region needs a schema line in `region-coder.ts` and its recorder line.

### The view and details tracks (version 2)

- **View** (`view-track.ts`): for each ally team, the state at the chunk's start (every non-zero flag byte, the last grid, the radar list), then per frame and ally team the flag changes, a new radar list when it changed (each contact's error as its residual from its prediction: the engine moves the error a constant step each frame between its slow updates) and a new grid (XOR with the previous grid).
- **Details** (`details-track.ts`): the details of every unit alive at the chunk's start, then per frame the units whose details changed: a mask of the changed words; the floats as residuals in fixed steps (unless lossless); the other words XOR the old; the commands XOR the old ones after dropping those done since; and the units gone.
- The player answers the renderer's view, details and orders requests from them (`on-request.ts`, `orders-answer.ts`), writing the block's view, details and orders regions as the exporter does: an orders answer is the units' queues and rally orders as the details track holds them, each unit cut to the exporter's share of the pool. Orders add nothing to a recording. Differences from a live engine: a live engine makes a new grid when a view is asked for and every 15 frames from then; a recording has the grid made at the last multiple of 15 frames. Details are as of the last multiple of 10 frames.

### The sound track (version 1)

- `sound-track.ts`: the chunk's Sound events, taken out of the chunk itself. Per frame the count, then per event its frame, channel and sound id, source unit, team and flags, epoch, volume (exact) and position (whole elmos in a quantised recording, exact in a lossless one) as the residual from the last position of the same source and sound in the chunk. No state across frames: a reader that starts mid-chunk loses nothing it would play.
- The decoder puts a frame's Sound events after its other events only while the page wants them (`StreamPlayer.wantSound`); the page wants them only while its sound plays (after a gesture, never while muted), so a viewer without sound fetches none of the track. A seek's state frame carries no Sound events.
- Encoding with `--tracks` without `sound` (or `--no-tracks`) leaves the Sound events in the chunks; the player reads both forms.

### The terrain track (version 1)

The ground changes during a game: craters, the ground levelled for each new building, terraforming. The render interface carries the current heights and a log of the rectangles rewritten (render interface 13, [snapshot.md](snapshot.md) "Terrain changes"); a recording carries them in a track of its own (`terrain-track.ts`).

- **A chunk's terrain file** holds the ground at the chunk's start, as the tiles of 32 by 32 heightmap vertices that differ from the header's heightmap (each tile's heights as their difference from the header's), then per frame the rectangles rewritten in it (the corner as its step from the last rectangle's, the size, the heights as their difference from the heights before). Heights are in 1/32 elmo in the full and thin tiers (the sim's ground under a unit to well under a pixel), exact float bits in the lossless tier. A chunk whose ground is the header's and that changes nothing has no file; the manifest lists the track (`terrain`) when any chunk has one.
- **Seek-safe in one file:** a seek to frame `F` reads the terrain file of the chunk holding `F` alone: its start plus its frames up to `F` give the ground at `F`, sent with the seek's state frame as the tiles that differ from the header's. The decoder copies and compares only the tiles the file names, never the whole map, and reads on from the seek's frame. The page compares the target's tiles, and the header's heights for the tiles it had changed besides, with the heights in the block, and writes and logs in the block's terrain log just the rectangle that differs in each tile, so a renderer re-uploads just those (`block/terrain-writer.ts`). A height equal to the header's in the file's steps is given as the header's own float, so a seek gives exactly the ground of playing up to its frame.
- **Why a state per chunk and not only the changes:** the changes alone are small (a 16-minute 11-player game, Taldarim V3: 293 rectangles, 112,821 heights, 67 KB of changes over the game), but a seek late in the game would then need every earlier chunk's file (or one file of the whole game before the first change can be drawn). Repeating the ground at each chunk's start costs more: on that game the terrain track is 1.71 MB (100 of 122 chunks have a file; median 20 KB, largest 45 KB), 5 % of the full tier's 34 MB, about 1.8 KB per second of game time against the stream's 35 KB. Periodic keyframes every few chunks would save most of that but make a seek read several files and the decoder replay them; at these sizes one file per seek is the simpler choice.
- **Playing:** the decoder sends a frame's rectangles with the frame (`DecodedFrame.terrain`); the page writes them into the block before the frame, as the engine side does. The playback buffer fetches a chunk's terrain file with its main file, at the same priority.

## Playing

### Decoder and player

- **Decoder** (`decoder.ts`, in a worker started from `player-worker.ts`) **holds no block.** It reads a chunk's segments as they are needed, decodes frame by frame into the interface's records, and packs each frame (units, pieces written, projectile and feature slots, events, regions, due table changes) into one `ArrayBuffer` (`frame-packet.ts`) from a bounded pool (`frame-pool.ts`, 8 MB), transferred to the page and given back once written.
- **How far ahead it decodes:** the page asks for up to 2 s of game time at the playback speed (at least 45 frames) beyond the frame drawn (`stream-player.ts`), and the decoder's host never holds more than 64 MiB of frames the page has not drawn, 8 MiB on a phone (`decoded-ahead.ts`).
- **Player** (`stream-player.ts`, the page's thread): owns the one block the renderer reads and its `BlockWriter` (`block-writer.ts`), which writes the frame slot, the pieces under each unit's sequence, the projectile and feature slots, events and regions as the engine side does. It keeps the clock, writes each frame when it is due (the only per-frame work on the page's thread), gives the packets back, answers playback (speed, pause), view and details requests, and asks for a track only once it is used: view and details when the renderer first asks for them, sound while the page plays it.
- **Decode pace** (`decode-pace.ts`): when decoding cannot keep up, the player plays at most 0.85 of the measured decode rate (no lower than 0.5 of real time), in steps of 0.05, rather than stutter.
- **Seek:** the page drops its queued frames and asks for frame `F`; the decoder opens the chunk holding `F`, decodes from its start to `F` and sends **one frame that holds everything live at `F`**: the units, every unit's pieces, the projectiles in flight, the features changed since the start, every region's last write, the events of the 60 frames before `F` and the older explosions of damage radius 300 or more that the chunk and its 60 frames before hold (a nuclear blast's light burns for longer; one from before those is missing), every table change up to `F`, the ground at `F` (the terrain track), and the tracks in use with their state. Beside it go the records of the units near the water in every sixth of the chunk's frames before `F`, at most 250 frames back (`decode/units-before.ts`), from which the renderer lays the foam behind them. The page clears what the block held of the time before and writes that frame. A seek begins a new seek epoch: the player writes the playback status with the new `epoch` and `epochPublish` before the state frame and tags every event it writes with it (see [render-interface.md](render-interface.md)).
- **Coarse heights first, then the full ones** (a recording with height files): the decoder opens with the header and the coarse file, fetched side by side, and gives the coarse heights expanded to the map's grid as the header's heightmap; the terrain track decodes over them. Once the first picture is drawn (or at once when the decoder fetches ahead before it), it fetches the full file and, when that is in, sends the page the full heights, the ground decoded over them at the last frame the page wrote, and the terrain changes of the frames it decoded since. The page writes the heights, the ground and those changes, logs the whole map as rewritten in the block's terrain log (so a renderer copies all of it, with no change in the renderer), and replaces the terrain of the frames it holds. A swap that arrives during a seek, or for an earlier seek, is kept and written with the next seek's state frame instead. If the full file does not load the coarse heights stay, with a warning in the log. The renderer's terrain scale (its lowest and highest height) is the coarse heights'.
- **Older recordings:** a recording of format 5, or of the lossless tier, has its heights in the header and plays as before. A page older than format 6 refuses a format 6 manifest (it reads only 5) and says the recording is damaged, with a retry that reloads the page and so gets the new one; a page of format 6 that meets a newer format says the site was updated (`isNewerFormat`).
- **No shared memory, no cross-origin isolation:** the watch page works without the isolation headers.

### The playback buffer

`playback-buffer.ts`, in the decoder's worker, decides what is fetched and when. Files are fetched whole and kept in the worker's memory until the decoder takes them or the play head passes them; a file read again later (a seek back) comes from the browser's HTTP cache (`network.ts`, `buffered-source.ts`); each request names the file's hash (`?sha256=`), so a cached copy is never wrong.

- **Files:** format 6 has a file for a chunk and one for each of its tracks, so a track is fetched only while it is in use. Format 7 has all of a chunk in one file, and a world file for every eight chunks, fetched before the first of them. What is said of tracks below is of format 6.
- **Budget:** at most 16 MB of compressed files ahead of the play head on a touch device, 32 MB otherwise.
- **Memory** (`packed.ts`): the browser hands a file over unpacked, about twenty times its compressed size (an 8v8's average chunk with its tracks 13 MB, a late one 22 MB). A file that is not read at once or next is therefore packed again with the browser's `CompressionStream`, to about a twelfth, and unpacked in pieces as the decoder reads it. The bytes are kept, not left to the HTTP cache, because a private window's cache is small and in memory: the models downloaded beside the chunks push them out, and they would be fetched twice. A browser that cannot pack (Safari before 16.4) keeps nothing ahead and reads the cache.
- **Targets**, in wall-clock seconds at the playback speed: the next 20 s at high priority; up to 120 s ahead while playing and 600 s while paused. Playback holds when less than 1 s is ahead and resumes at the larger of 2 s and 1.25 times the measured wait plus 1 s (at most 120 s), or when the budget is 90 % full.
- **Priorities** (`request-plan.ts`), highest first:
  1. the files the decoder is waiting for;
  2. within the next 20 s: each chunk's main file, then the tracks in use in the order view, sound, details;
  3. tracks not yet in use for the next two chunks, when the link carries at least twice what playing needs (so opening a view or a unit later costs no wait);
  4. further main files and view tracks;
  5. then sound tracks;
  6. then details tracks.
  Nothing is fetched beyond the byte budget except the urgent 20 s.
- **Requests:** at most 3 at once, at most 2 of them of low priority. A file of 128 KB or more is fetched alone, and not while the decoder waits for another file. No first byte in 15 s, or a body silent for 10 s, gives the request up and asks again, after a pause that starts at 0.5 s and doubles up to 8 s; a client error other than 408 and 429, three times, fails for good.
- **Look-ahead:** if the next 120 s would arrive late at the measured link speed, everything is raised to high priority (`look-ahead.ts`).
- **Link speed** (`throughput.ts`): answers of 32 KB or more, timed from first to last byte, cache hits excluded; the estimate is the lower of two moving averages with half-lives of 3 s and 12 s.
- **Start, hidden page, seek:** nothing is fetched ahead before the first picture; the page's own first requests (`early-fetch.mjs`: manifest, header, the coarse heights, the start chunk and the map's minimap, asked for from the HTML before the scripts load) count toward the link speed. A hidden page fetches nothing new. A seek cancels what is no longer wanted, except files the decoder waits for.
- **The page's own files** (statistics, players' cursors, models with their textures' previews and icons, whole textures, sounds, in that order) go through a gate (`watch/link-gate.mjs`), all at low priority. It counts a file until its body is in, or has brought nothing for 30 seconds. While the stream is short of data 1 small file goes at once. Until it holds 10 seconds ahead, up to 6 small ones go while less than 64 KB of them are under way, about what a link carries in a round trip. Then the bound is 256 KB, and 2 large files (over 512 KB) go beside them. A large file waits while one of a better rank does. A far unit is a box until both its model and its icon are in, so the two kinds take turns.
- **Models before textures** (`renderer/ts/scene/src/models/model-loader.ts`): the loader asks for up to 8 files at once (the gate still decides how many go out), the models the frame shows first. A model is drawn as soon as its file is in, with the engine's stand-in textures, so units are untextured in their team's colour rather than boxes; then each texture's preview (pipeline.md, "Texture previews"), then the textures whole, which replace the previews in the materials that use them.
- **Status** (`buffer-status.ts`): `starting`, `playing`, `buffering`, `retrying`, `too-slow` or `offline`, sent to the page at once on a change and otherwise at most every 250 ms; the interface shows it as the connection mark (see [interface-guide.md](interface-guide.md)).

### Sound

Sound plays from the Sound events in the block, whichever flow fills it (`pages/player/sound/`).

- **Nothing before a gesture:** no audio context, no fetch, no decoding and no event read until a pointer, key or touch starts the sound with it switched on. Muting suspends the context, and the stream then drops the sound track.
- The context runs at 44.1 kHz, or 24 kHz where the viewer chose it. At most 32 voices (16 on a low device profile; 16 or 8 where chosen: [interface-guide.md](interface-guide.md)), at most 6 new ones per drawn frame, 2 of them of one sound (`sound-engine.mjs`); a voice that gives way to a stronger sound fades out over a few milliseconds, and a seek ends them all; nothing plays at 8 times speed or faster; a sound quieter than 0.002 at the listener takes no voice.
- **Distance:** inverse distance with a reference of 200 elmos and a rolloff of 5 times the sound's own, scaled by the camera's height (`attenuation.mjs`), also for sounds already playing. Events more than 15 frames behind, or from another epoch, are dropped.
- **Output:** effects and music go through one limiter (`output-limiter.mjs`), which changes nothing below -4 dB of full scale. Recorded music plays at BAR's music volume (50 % unless the viewer changed it in a game).
- **Sound bank:** decoded sounds up to 32 MB (16 MB on a touch device), least recently used dropped first; at most 2 fetches at once; the 8 sounds a recording plays most are fetched first. Fetching waits until the stream holds 15 frames and is not seeking.
- A minute with no Sound event from a recording that lists sounds is reported as a fault in debug mode.

## Sizes

Measured on the two reference replays, full tier, Brotli 9, interface version 10:

| | 1v1 (6.7 min) | 8v8 (71 min) |
| --- | ---: | ---: |
| header and chunks | 2.3 MB | 416 MB |
| sound track | 22 KB | 2.3 MB |
| raw recording (gzip level 1) | 30 MB | 11 GB |

The terrain track adds about 5 % where the ground changes much (Taldarim V3, 16 minutes, 11 players: 1.71 MB of 34 MB at interface 13, format 5) and almost nothing where it does not (the 1v1's: eleven levelled building sites). The 8v8 streams at about 0.1 MB per second of game time; its chunks have a median of 0.65 MB and a largest of about 2 MB; its header is 4.3 MB in format 5, 0.11 MB with the height files of format 6 beside it (1.26 MB full, 0.14 MB coarse, shared by the replays on its map). The thin tier is about nine tenths of the full tier on the 8v8.

## The block's size

The player writes one block, an `ArrayBuffer` of the size the recording's header gives: 19.7 MB for the 1v1 and 26.0 MB for the 8v8, because the engine side lays the block out for its maxima (32,000 units, 32,000 features, 16,384 projectiles, 65,536 events, 256,000 piece records). What depends on those maxima and not on the game is 16.2 MB in both: the two frame slots 4.1, the piece pool 4.3, the event ring 3.4, the feature table 1.3, the builder list 1.0, the projectile table 1.1, the piece directory 0.5, the view 0.6. The rest is the map's heights (3.2 MB for the 1v1's map, 9.5 MB for the 8v8's), the tables and the small records.

Sizing it by the recording's own maxima would save at most those 16 MB of reported memory (the page's ArrayBuffer bytes, which a browser counts against a phone's budget), but little that is resident: an `ArrayBuffer` is zeroed by the operating system as it is touched, so the part nobody writes costs no memory (allocating 26 MB in Node raised the resident size by 0.1 MB; writing 3 MB of it raised it by 3.4 MB), and the tables indexed by unit id (the directory, the view, the feature table) are touched all over, since the engine's ids are spread over the whole range. It is also not the player's alone: the manifest holds no maxima (the 1v1's units, projectiles, events, features and pieces at most), so the encoder would have to write them, and the player would lay the block out again with new offsets (every patch of the header file is at an old offset). Left as a proposal; the exporter's block (the engine's) is sized the same way.

## The statistics and cameras files

Two side files beside the recording's manifest, written by `replay stats` (`tools/replay/src/stats/`) and read by the watch page (`pages/player/watch/transport.mjs`; a missing file is not an error). Statistics come from the recording's block (the same gatherer, `pages/player/data/live-stats.mjs`, as in the engine viewer); chat and cameras are decoded from the replay file with `pages/player/data/replay-messages.mjs`. Both are plain JSON.

### `stats.json` (format `bar-replay-stats`, version 1)

| Field | Type | Meaning |
| --- | --- | --- |
| `format`, `version` | string, number | `bar-replay-stats`, 1 |
| `replay` | object | The replay's identity as in the manifest: `id`, `fileName`, `sha256`, `engineVersion`, `gameVersion`, `map` |
| `frames` | `{first, last, perSecond}` | The first and last frame of the recording and frames per second |
| `binFrames` | number | Frames per bin of the series below (`perSecond`: one bin a second) |
| `teams` | `{team, allyTeam, name}[]` | Teams that are present and not Gaia |
| `unitsAlive` | number[][] | Per team id, the unit count at each bin |
| `damageTaken` | number[][] | Per ally team, the damage received in each bin |
| `series` | object | Per ally team and bin, one list for each of `damageDealt`, `metalProduced`, `energyProduced`, `unitsKilled`, `unitsDied`, `unitsProduced` |
| `events` | object[] | Markers, see below |
| `chat` | `{frame, from, to, text}[]` | Chat lines in the replay's order; empty when `replay stats` was not given the replay file |

- A list shorter than the game has the bins reached; a team without data has an empty list.
- An event is `{frame, kind, allyTeam}` with `team` (when the event is about one team) and `unitId` (for `commander-died`, `tier2`, `tier3` and `nuke`: the unit it is about). `kind` is one of `commander-died`, `tier2`, `tier3`, `nuke`, `team-died`, `ally-eliminated`.
- A chat line's `from` is the player's name, `server` for player number 255, or `player N` when the number has no name. `to` is `all`, `allies`, `spectators` or `player:N`.

### `cameras.json` (format `bar-replay-cameras`, version 1)

| Field | Type | Meaning |
| --- | --- | --- |
| `format`, `version` | string, number | `bar-replay-cameras`, 1 |
| `players` | `{player, name, team}[]` | The players who played (spectators are left out) |
| `samples` | object | By player number (as a string), a list of `[frame, x, z, distance, yaw, pitch]` in frame order |

- A sample is the player's last camera in a second of game time (30 frames), kept only when it differs from the sample before it: the target moved by 32 world units or more, the distance changed by 5 % or more, or an angle changed.
- `x`, `z` and `distance` are rounded world units; `yaw` and `pitch` are in hundredths of a radian.

## The cursor track

A side track beside the recording, made from the replay file (not from the raw recording, so it needs no engine run and no re-encoding) by `replay cursors` with the page's own decoder (`player/data/track.mjs`, `player/data/replay-messages.mjs`); the watch page reads it only while cursors are shown ([interface-guide.md](interface-guide.md)).

- `cursors/index.json`: format `bar-replay-cursors`, version 1, frames per second, part length (1920 frames, 64 s), the last frame, the players who sent anything, the counts, and per part its file, first frame, frames, bytes and SHA-256.
- `cursors/NNNN.bin.br`: one part, Brotli 9. A version byte; per player its number and counts; then per player its columns: sample frames (the first as a signed offset from the part's start, then steps), x and z as signed steps, click frames, click kinds (one byte: the order's colour class or a map point), click x and z. Numbers are varints (signed ones zigzag). Each part repeats each player's last sample before it and first after it, so a part read alone draws its whole stretch.

| | 1v1 (6.7 min) | 8v8 (71 min) |
| --- | ---: | ---: |
| samples, clicks | 5,481, 886 | 244,810, 16,835 |
| parts | 7 | 67 (median 10 KB, largest 29 KB) |
| bytes | 18.6 KB | 754 KB (0.18 % of the recording) |

## What the format does not carry

The camera, playback and asset channels (the player and the page answer them), anything the render interface does not carry ([render-interface.md](render-interface.md)), chat, map marks, players' cameras and cursors (side files made from the replay; see [pipeline.md](pipeline.md)), and the frames after the game's end.

## Versions

| Part | Version (where it is written) | Changes when |
| --- | --- | --- |
| the replay | its SHA-256 and game id (manifest) | never: a replay file is fixed |
| the engine that plays it | engine version (manifest; a replay plays only on its own engine version) | never for a given replay |
| the render interface | its layout version, `LAYOUT_VERSION` (raw header, stream header, manifest `interfaceVersion`) | the block's layout changes (not its live version: the locator and the command ring are never recorded; [render-interface.md](render-interface.md), "Versioning") |
| the raw recording | raw version (raw header) | the recorder's file changes; the encoder reads only raw version 2 of this repository's interface version (`tools/replay/src/encode/raw.ts`) |
| the stored format | format version (manifest; chunk and track versions in each file's header) | the encoding changes |
| the encoding's options | tier, quantisation, chunk length, compressor, tracks (manifest) | a recording is encoded with other options |
| the player | `FORMAT_VERSION` and the versions it reads, `READ_VERSIONS` (`renderer/ts/stream/src/format/manifest.ts`), and the render interface's `LAYOUT_VERSION` | it plays only these and refuses others with a message saying what to do |

- A new stored format: recordings are encoded again from their raw recording (minutes), or recorded again if the raw was not kept (an engine run of about half the game's length for a large game).
- A new layout version: recordings are made again, since the raw recording holds the previous block's layout. The player builds the block in the recording's interface version and the renderer reads only its own.
- A new engine version: nothing; a replay and its recording are tied to their engine version.

Ideas for a later format are in [format-ideas.md](format-ideas.md).
