# Architecture

BAR in the browser plays Beyond All Reason replays in a web page. The game's simulation is the Recoil engine's own headless build, compiled to WebAssembly and unchanged in what it computes; everything the player sees is drawn by renderers of this project, written in TypeScript, from one block of memory the engine side fills after every simulation frame: the **render interface**. A recorded copy of that block's changes lets a page play a replay with no engine at all.

## Two flows, one contract

```
 Engine flow (computers)                          Recorded flow (phones and computers)

 replay link ─▶ content (pool files, map,         replay ─▶ engine under Node (offline, once)
               replay) into the page's storage              └─ exporter ─▶ recorder ─▶ raw recording
        │                                                               │
        ▼                                                               ▼
 simulation worker: wasm64 engine                          encoder ─▶ published folder
   (Recoil headless + our seams)                              (manifest, chunks, tracks,
        │ exporter writes after every frame                    asset list, statistics)
        ▼                                                               │
 render interface block (in the engine's memory)                        ▼
        │                                                  decoder worker ─▶ frame packets
        │                                                               │
        │                                                  stream player: writes the block
        │                                                  (an ordinary ArrayBuffer)
        └──────────────────────┬────────────────────────────────────────┘
                               ▼
              renderer: reader ─▶ frame builder ─▶ backend (WebGPU or WebGL2)
                               │
                               ▼
              viewer interface: playback bar, panels, minimap, sound, settings
```

- **Engine flow.** The page runs the real simulation. It loads the replay, its map and its game version lazily (the game's scripts and definitions before the start, its models in the background, anything else when the engine opens it, textures the engine opens as stand-ins), starts the wasm64 engine in a worker, checks the replay's own sync checksums as it plays, and draws from the block the engine's exporter writes in shared memory. It needs 64-bit WebAssembly memory, shared memory (so cross-origin isolation) and several GB of memory. Seeking backwards means simulating again from the start; seeking forwards runs the engine at its top speed.
- **Recorded flow.** The same engine and exporter run once, offline, under Node; a recorder keeps every change of the block and every answer the exporter would give on request. An encoder turns that into a compact, chunked recording. In the page a decoder worker turns chunks back into frames and a player writes them into a block of the same layout. It needs no shared memory, no isolation and little memory, and can seek anywhere. Phones use only this flow (Safari has no 64-bit WebAssembly memory, and phones lack the memory for the engine).

A renderer cannot tell the two flows apart: both fill the same block, and the renderer's requests (camera, playback speed and pause, a unit's details, one ally team's view, a file from the game's archives) are answered either by the engine side or by the player.

## Layers

| Layer | What it does | Where |
| --- | --- | --- |
| Engine | Recoil's headless build at a pinned release, with a small set of seams (inserted lines) that let it build for wasm64 and call our code | upstream tag plus the patch series in `engine/versions/<tag>/`, one per supported version (a site serves an engine package per version, and a page picks the one a replay or battle was made with: `pages/shared/site-engines.mjs`); list in [seams.md](seams.md); the wasm platform and build are new files of the series; our engine-side code (exporter, recorder) is the module `engine/RecoilModule.cmake` links in |
| Exporter | Reads simulation state after every frame and writes the render interface block; answers the renderer's requests | `engine/render-interface/` |
| Render interface | The contract: one block, offsets only, versioned; defined once and generated into C++, TypeScript and the reference tables | `interface/` (definition and generator); reference [snapshot.md](snapshot.md); guide [render-interface.md](render-interface.md) |
| Recorder | Writes the block's changes and the on-request answers to a raw file, offline | `engine/recorder/`, built into the wasm engine for Node or a native build (`engine/RecoilModule.cmake`) |
| Stream encoder | Turns a raw recording into the published format | `tools/replay/src/encode/` (`replay encode`; run the replay tool as `node tools/replay/src/cli.ts <command>`) |
| Stream player | Decoder (worker) and player (page) that fill a block from a recording | `renderer/ts/stream/` |
| Renderer | Reader, frame builder, two backends; asset readers | `renderer/ts/scene/` (reader, frame builder, viewer, shared by both backends), `renderer/ts/webgpu/` (WebGPU backend), `renderer/ts/webgl2/` (WebGL2 backend), `renderer/ts/assets/` (S3O, SMF, SMT, DDS readers) |
| Pages | Landing page, watch page (recorded flow), viewer page (engine flow), the shared interface, debug mode, feedback form, sound | `pages/`, one package each ([site.md](site.md), "Packages"): `landing/`; `player/` (`watch/`, `viewer/`, `replay/`, its interface `ui/`, `debug/`, `sound/`, `cursors/`, `data/`); `ui/` (the style, shared components, `feedback/`); `usage/`; `shared/`; the site builder in `site/` |
| Publishing | One replay to a published folder; the index; phone textures; the site export | `replay publish` (`tools/replay/src/pipeline/`, with `publish/`, `index/`, `stats/`, `textures/`); see [pipeline.md](pipeline.md) |
| Tests and tools | Browser runner and checks, sync tools | `tests/`, `tools/replay/` (helpers the commands share in `src/common/`), `scripts/` (listed in [scripts/README.md](../scripts/README.md)); see [testing.md](testing.md) |

The product's pages live under `pages/`; the test pages (conformance, probes, measuring pages) under `tests/browser/pages/`, and they import the product's modules from `pages/`.

## Where each kind of data comes from

| Data | Source | How the page gets it |
| --- | --- | --- |
| Simulation state (units, pieces, projectiles, events, features, teams, players, statistics) | the engine, through the exporter | engine flow: the block in the engine's memory; recorded flow: chunks |
| A unit's details, one ally team's line of sight | the exporter, on the renderer's request | engine flow: answered on the engine's next draw tick; recorded flow: the recording's views and details, answered by the player |
| Unit, weapon, feature and icon definitions; teams; map description, lighting, ground | the exporter's tables, written once or when they change | the block; a recording's header holds them |
| Models (S3O), textures (DDS, TGA, PNG), the map (SMF, SMT) | BAR's game archive and the map archive | engine flow: asset requests answered from the archives through the block; recorded flow: files by content hash listed in the recording's `assets.json` |
| Phone textures (ASTC, ETC2) | made from the game's textures offline | by content hash, listed beside the originals |
| Sounds | BAR's sound files, named by the sound item table | fetched by content hash when first played |
| Chat and players' cameras | the replay file itself (not simulation state) | engine flow: decoded from the replay file in the page (`player/data/replay-messages.mjs`); recorded flow: `stats.json` and `cameras.json` beside the recording, made by `replay stats` |
| Players' cursors and clicks | the replay file itself: BAR's cursor broadcasts, orders given at a place, map points | one decoder (`player/data/replay-messages.mjs`) for both flows: in the page from the replay file (engine flow), or by `replay cursors` into the `cursors/` track beside the recording |
| Statistics for the playback bar's graphs and markers | the engine's team statistics and game event log (in the block) | engine flow: as the game is simulated; recorded flow: `stats.json`, made from the recording (`replay stats`) |
| The list of replays | the published folders | `replays/index.json` (`replay index`) |

## Principles

- **The simulation is the ground truth.** The engine is never changed in what it computes; every engine edit is a small seam, and sync checksums against the replay's own decide whether a build is right. See [engine-port.md](engine-port.md).
- **One contract.** Renderers read only the render interface; they never link engine code or read engine objects. The interface is defined once; its C++ writer, TypeScript reader and reference are generated, and a binary fixture per version cross-checks both sides.
- **Offsets, not addresses.** The block holds no pointers, so a copy of it (in another memory, in a file, in a recording) reads the same way.
- **The renderer draws from plain data.** The frame builder turns the block into arrays; a backend only uploads and draws them, so a second backend costs little and the CPU side is tested without a GPU. See [renderer.md](renderer.md).
- **Content by hash.** Every published file other than the index is named by its hash or lives under a key that changes when its inputs change, so it can be cached for good. See [pipeline.md](pipeline.md) and [site.md](site.md).

## Further reading

[README.md](README.md) lists every document.
