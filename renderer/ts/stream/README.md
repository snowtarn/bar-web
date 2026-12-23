# The stream: recordings played into a render interface block

Plays a recorded render stream: a recording's chunks are fetched, decoded in a worker and written into a render interface block in an ordinary ArrayBuffer, which the renderer reads with its own reader as if an engine wrote it. The replay tool writes the stored format with the same column, series and log modules. The format is in [docs/recorded-stream-7.md](../../../docs/recorded-stream-7.md), the player and the playback buffer in [docs/recorded-stream.md](../../../docs/recorded-stream.md).

```
storage ──> playback buffer ──> decoder (worker) ──> frame packets ──> player (page) ──> block ──> renderer
  (fetch/)      (fetch/)        (decode/, format7/,                    (player/,        (block/)
                                 tracks/)                               tracks/)
```

## Layout

- `src/format7/`: the stored format: the index (`INDEX_VERSION`, the version a player plays), columns and what is made of them (series, logs, records, texts), and the readers of the start file, chunks and world files.
- `src/format/`: what a player works with whatever the files are: the manifest, frames, and the map's height files (`heights.ts`, `base-heights.ts`).
- `src/tracks/`: the state a chunk's views, details, sounds and ground are decoded into, and the answers to the renderer's view, details and orders requests made from them.
- `src/block/`: where a recording's regions are in a block, and the writer that publishes decoded frames into it.
- `src/decode/`: the decoder (a recording to frames, a seek to its chunk's start), the frame packet sent to the page, and the pools that keep decoding free of garbage.
- `src/worker/`: the decoder's worker and its messages with the page; `open.ts` starts a player with its decoder in a worker (pages) or on the same thread (tools, tests).
- `src/fetch/`: sources (a server, a directory, memory) and the playback buffer: what to fetch next, the link speed, the budgets.
- `src/player/`: the page's player (clock, seeks, speed) and the decode pace.
- `src/bench/`: the decode rate of a stretch held in memory, for the decode test page.
- `src/testing/`: test helpers (a recording made in memory, a fake network).

`src/index.ts` is what the pages use: the player opened in a worker, the playback buffer's budgets and the player's types. The replay tool and the tests import the modules themselves.

## The render interface

The block's layout comes from the scene package's entry for the generated definition (`renderer/ts/scene/dist/interface.js`), so `renderer/ts/scene` is built first. A recording plays only if it is of the version `INDEX_VERSION`; the player builds the block of the interface it has from it, whatever interface it was recorded through.

## Use

`npm run build` writes `dist/` (the scene package's build included); `npm run lint`; `npm test` (the decoder, the playback buffer against a fake network, the player against the scene's frame builder).
