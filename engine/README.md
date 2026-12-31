# engine

Our side of the engine port: the edits to Recoil as a patch series (with the wasm platform and build as new engine files), and our code that the engine links in as a module. The principles are in [docs/engine-port.md](../docs/engine-port.md), every edit to an upstream file in [docs/seams.md](../docs/seams.md), the build steps in [docs/building.md](../docs/building.md).

## versions/ and default-version.txt

The engine versions we support: one folder per upstream release tag, `versions/<tag>/`, each holding that version's engine edits (seams) as plain diffs against the tag. `scripts/engine-versions.sh` lists them; a script works on one, `ENGINE_VERSION`, by default the one `default-version.txt` names; a site serves an engine package per version. Each series is self-contained: a patched upstream tree builds a plain headless wasm engine with a standard CMake call and the series' toolchain file, without this repository (see [docs/building.md](../docs/building.md)).

`default-version.txt` names the default version (now 2026.09.03, what most of BAR's players run, not the newest): a game of our own runs it (a skirmish, a room we open), and the site's `site.json` names it as `engine.default`; a game joined or watched runs its own version. No engine key reads it, so changing it rebuilds nothing.

- `upstream.txt`: the upstream repository, release tag and commit the series applies to.
- `recoil.patch`: the engine repository, without its submodules. Besides the seams it adds new files:
  - `rts/System/Platform/Wasm/`: the wasm platform, as upstream's `Linux/`, `Mac/` and `Win/` are theirs: crash handler, thread support, CPU topology, libc stubs, the futex for upstream's `Linux/Futex.cpp`, the static AI table with `SharedLib` for wasm, and a libcurl stub for pr-downloader (the wasm engine never downloads).
  - `rts/build/cmake/Wasm/Toolchain.cmake` (the CMake toolchain file: wraps Emscripten's, picks `wasm32` or `wasm64` and `node` or `web`) and `RecoilWasm.cmake` (included after the engine's `project()`: compile and link flags, the platform's source lists, the static AIs).
  - `rts/build/cmake/RecoilExtraModules.cmake`: the module hook, below.
- `streflop.patch`, `pr-downloader.patch`: the two submodules that need changes, against the commits the tag pins.
- BARb (`AI/Skirmish/BARb`, BAR's skirmish AI) has its own series per version in [`barb/<tag>/`](barb/README.md), applied by the same script after these.
- Applied, checked and written by `scripts/engine-patches.sh apply|check|export`.

## light/

The light engine, which every game but a player's on BAR's lobby runs: a patch on top of a version's own series that leaves out what only drawing needs and sizes tables to their use. See [light/README.md](light/README.md).

## RecoilModule.cmake

Our code in the engine, attached through the series' one hook: configure the patched engine with `-DRECOIL_EXTRA_MODULES=<this directory>`, and it includes this file once every engine target is defined. The contract: a module directory holds a `RecoilModule.cmake` that adds its sources, include folders and libraries to the engine targets it wants; the engine reaches the code only through its weak calls. Without the option the engine is the plain one.

This module adds `spring/`, `recoil/spring/`, `render-interface/` and `recoil/render-interface/` to `engine-headless`, `recorder/` and `recoil/recorder/` to native builds and wasm builds for Node (the replay tool records with the latter), and `recoil/wasm/` to wasm builds (all of it for a page, the sleep's switch alone for Node). `scripts/build-wasm.sh` passes the option.

## spring/

The engine reads the rest of the module makes and the commands it sends, named after the Lua API: `Spring::GetUnitHealth(unitID)` reads what `Spring.GetUnitHealth` reads, `Spring::GetWeaponDef(id)` what `WeaponDefs[id]` gives, `Spring::SendCommands(commands)` does what `Spring.SendCommands` does. Each function takes ids and returns plain values, and its comment says which Lua function it follows and where it differs (Lua's reads stop at what a widget may see; ours read everything, as a spectator's full view does). Reads Lua has no function for (a unit's pieces' change flag, the corner heightmap, the sounds the engine plays) say so. Engine-free declarations: `recoil/spring/` implements them against the engine, `tests/StandIn.cpp` against a plain world for the unit tests. A new engine version touches `recoil/spring/` (and `surface.txt` names what it uses); the readers above it need not change.

## recoil/

The module's files that reach the engine, and the only ones: each includes engine headers, and the rest of the module (`spring/`, `render-interface/`, `recorder/`, `tests/`) reaches no engine header, even through another header. `recoil/spring/` implements the reads `spring/` declares. `recoil/render-interface/` attaches the render interface to the engine: the event client that hands the engine's call-ins to the feed as ids and plain values, the weak calls and the settings, and the page's input and UI. `recoil/recorder/` starts the recorder (and, as a test tool, the piece dump that makes the renderer's piece fixture), `recoil/wasm/` wraps libc calls the wasm engine makes (its sleep after a frame, its clocks).

- `surface.txt`: the engine headers these files include and the engine declarations they use (types, fields, methods, globals, macros, with their types), by the header that declares them: what a new engine version must still offer. Generated by `scripts/engine-surface.sh write` (do not edit); `scripts/check.sh` fails when it is stale or a file outside `recoil/` reaches the engine. Read with libclang (`tools/engine-surface`) and the compiler arguments of the kept web build.

## wasm/

- `node/splat-check.mjs`: checks a JavaScript engine for the V8 `v128.load32_splat` bug that desyncs the simulation. Run by `scripts/wasm-headless.sh` and the page's simulation worker.

## widgets/

- `sync_logger.lua`: the LuaUI widget that writes every simulated frame's sync checksum (and sim time, unit counts, profiler totals, optional state dumps) for a wasm engine run, which the replay tool and the replay page check against the replay's checksums. The native recording build writes its checksums itself and runs without it.

## render-interface/

The render interface: what publishes the simulation state into shared memory for the renderers and answers their requests. Started by a weak call at the end of `CGame::LoadFinalize`. See [docs/render-interface.md](../docs/render-interface.md). Here everything that knows no engine: the feed (`RenderInterfaceFeed`: what each call-in and frame publishes) and its readers (units, pieces, projectiles, features, sounds, teams, view), the block's layout, the tables, the encodings, the request inboxes, and the control channel (`RenderInterfaceControl`: playback, assets, quitting after the game). They reach the engine through `spring/`; the event client and the page's input and UI are in `recoil/render-interface/`.

- `generated/`: the block's layout and region placement, generated from `interface/` (do not edit).

## recorder/

Writes what the render interface publishes, frame by frame, to the raw recording file that the stream encoder reads, with what the feed writes only on request taken for every ally team (`RecorderOnRequest`). Linked into the native recorder and the wasm Node build. See [docs/recorded-stream.md](../docs/recorded-stream.md). Its start is in `recoil/recorder/`.

- `generated/`: the regions a recording copies, generated from `interface/` (do not edit).

## tests/

Native unit tests of `render-interface/` and `recorder/`, built with the host's compiler against `StandIn.cpp`, a plain world in place of `recoil/spring/`: no engine and no Emscripten. Run by `scripts/engine-unit-tests.sh` (and `scripts/check.sh`).
