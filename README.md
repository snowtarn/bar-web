# bar-web

Beyond All Reason, playable in a web browser at [bar.snowtarn.dev](https://bar.snowtarn.dev). It runs skirmish games against AIs, multiplayer games through a relay, and recorded games as replays, on a desktop or a phone.

The aim is to bring the game to people who cannot or will not install it today: an unsupported platform, no rights to install software, or simply the hassle. A shared link puts friends in a game together in less than 30 seconds.

This is not a complete port of all of Beyond All Reason. The goal is to keep most of the game's look and feel while making it playable in a browser. Most of the code lives outside the engine and the game, and the interfaces to both are kept small, so that new releases of either need few changes here.

## How it works

1. The engine is compiled to WebAssembly.
2. On every frame, the engine exports the game's full state to a buffer.
3. A renderer outside the engine, written in TypeScript for WebGPU or WebGL2, draws from that buffer and loads assets as it needs them.
4. Input from the page and the renderer goes back to the engine.

Most of the code is in step 3, which is isolated from the engine. Steps 1, 2 and 4 touch the engine, and that interface is small. Even on low-end phones this stays above 30 frames a second.

For replays, step 2 can run ahead of time and step 3 can play its output at any later time, without the engine. That gives replays that play like a video, at [bar.snowtarn.dev/replays](https://bar.snowtarn.dev/replays). Streaming a replay takes about the bandwidth of a 480p video, plus 100 to 200 MB of assets loaded once per device.

## The parts

- **The engine in WebAssembly.** The changes are mostly build scripts, WebAssembly as a new platform, and two bug fixes. That is under 1,000 lines, almost all in new files: 84 lines are added to upstream's files. Each edit is listed in [docs/seams.md](docs/seams.md), and the patch series is in [engine/versions/](engine/versions/).
- **Hooks into the engine.** Two one-line hooks: one starts the export once a game has loaded, the other reports where the terrain changed.
- **Reading and exporting the game state.** This is linked into the engine at build time, in [engine/render-interface/](engine/render-interface/). It reads some of the game's internal data, only the parts that are fairly stable. The layout of the state is defined once in [interface/](interface/).
- **Input.** Selections, orders and key presses go back to the engine through a command channel beside the exported state, described in [docs/snapshot.md](docs/snapshot.md).
- **The game's Lua UI.** State from the game's Lua widgets has to reach the TypeScript renderer, and that is the hardest part. There are four ways to get it:
  1. Hook into the UI library the widgets use. Many widgets draw with GL directly, so this does not reach all of them.
  2. Read the widgets' internal state, which is brittle.
  3. Use the APIs each widget offers, which do not give enough state and need work for each widget.
  4. Intercept the GL calls the widgets make. This works for widgets that only draw in 2D, which are simpler to emulate.

  For now the page does 4, for a set of the widgets that matter most in play, in [pages/player/barui/](pages/player/barui/). The aim is 1.
- **The renderer.** It draws the game state, in [renderer/](renderer/). It was written almost entirely by AI coding agents.
- **The relay.** Browsers cannot open raw TCP connections or send UDP, so multiplayer games and the lobby go through a small relay, in [tools/bar-relay/](tools/bar-relay/). It runs in Germany, so players far from there get a higher ping.

## Keeping it maintainable

The main question for a browser port is how much breaks between releases of the engine and the game, and what breaks when it does. Most of the AI-written code is not reviewed line by line, so the design keeps that code isolated and the critical parts, the engine changes, small and reviewable.

When something new appears between the engine and the renderer, such as a new kind of animation or a unit drawn in a new way, the browser version should only look a bit off for a while: a missing animation, a unit that is not drawn, an action that is not offered. The core game keeps working, and everything looks right until the new feature appears. That has happened several times during development. Attack ranges and plasma shields were not drawn at first, and submarines still do not look fully submerged. It is awkward, but it does not affect play.

Running a full game in a browser with no install is also an example for other games. Many more games could run in browsers than do today, and Beyond All Reason can show how.

## The code

Start with [docs/README.md](docs/README.md).

| Folder | Contents |
| --- | --- |
| `engine/` | Engine-side code compiled into Recoil through the seams: the render interface exporter, the recorder, the wasm glue, seeking |
| `interface/` | The render interface's single definition and the generator of its C++, TypeScript and reference tables |
| `renderer/` | The renderers (WebGPU, WebGL2), the stream player and the asset readers |
| `pages/` | The pages as packages ([pages/README.md](pages/README.md)): the landing page (`landing/`), the replayer (`player/`: watch and engine viewer), the style and components both use (`ui/`), the data helpers both use (`shared/`), usage statistics (`usage/`) and the site builder (`site/`). See [site.md](docs/site.md), "Packages" |
| `tools/` | The replay tool ([tools/replay](tools/replay/README.md)): fetch, record, encode, statistics, phone textures, publishing and index, run with `node tools/replay/src/cli.ts <command>`. The relay ([tools/bar-relay](tools/bar-relay/)) |
| `scripts/` | Build, run, publish and check scripts |
| `tests/` | Unit tests, browser tests and their test pages, fixtures |
| `docs/` | Documentation |

## Quick start

```sh
make help      # the build steps
make check     # lints, generated files, unit tests (scripts/check.sh)
make replay    # the replay tool's packages
node tools/replay/src/cli.ts help
```

Node 26 or later, bats and shellcheck are needed for the checks. The engine builds need Docker (native) or the pinned Emscripten SDK (`make emsdk`). [docs/building.md](docs/building.md) has the engine's build steps and [docs/testing.md](docs/testing.md) the checks.

All scripts use `BAR_WEB_ROOT` (default `~/bar-web`, a folder outside the repository) as the workspace for the engine checkout, downloads, caches and run output. `scripts/check.sh` runs the lints and unit tests.
