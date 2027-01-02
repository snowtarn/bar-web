# Scripts

Build, check and browser scripts. Each script's header says what it does and how to call it. The replay pipeline (fetch, record, encode, publish, index and the bucket) is the replay tool, `node tools/replay/src/cli.ts <command>` (`help` lists them); the `Makefile` names the build steps.

| Script | What it does |
| --- | --- |
| `lib.sh` | Shared helpers: the heavy lock, extracted maps, `replay_tool`; sources `engine-lib.sh` |
| `engine-lib.sh` | The helpers the engine build reads (the workspace root `BAR_WEB_ROOT`, the live version, the kept builds' folders, npm packages, `die`, `log`); apart from `lib.sh` so that a change to the others does not change the engine key |
| `page-site.sh` | Helpers for the scripts that serve pages from links to the repository: the renderer's builds, a test page's site, a report's pictures |
| `processes.sh` | Commands that end with everything they started: a script's own session, a step that is ended once it says nothing |
| `stamps.sh` | Content-hash stamps: a check step that passed on the same inputs is left out |
| `check.sh` | Pre-merge check: lints, unit tests, generated files, doc paths, headless browser and engine viewer |
| `check-doc-paths.ts` | Every path, make target and replay command the Markdown files name exists |
| `check-disk.sh` | Fails when a file system has less free space than required |
| `telemetry-returning.py` | Returning visitors from an export of the telemetry batches (`uv run`; [telemetry](../docs/telemetry.md)) |
| `barb-generic-wrappers.sh` | Rewrite BARb's AngelScript registrations into the `CIRCUIT_AS_*` macros of its `ScriptGeneric.h` |
| `barb-patch.sh` | `write` and `check` BARb's generated patch, `engine/barb/<version>/generic-wrappers.patch` |
| `engine-patches.sh` | `apply`, `check` and `export` an engine version's patch series in `engine/versions/<version>/` |
| `export-tree.sh` | An engine checkout as a plain tree with a VERSION file, like a release tarball |
| `with-build-slot.sh` | Runs a command while holding one of the two build slots |
| `build-native.sh` | The native Linux headless engine (upstream's Docker build) |
| `engine-source.sh` | Upstream's engine tag with the patch series applied, for a recorder release or the site's engine (`ENGINE_MIRROR`: from a local clone) |
| `build-recorder.sh` | The recording build: wasm64 for Node with the recorder, optimised, kept for the layout version |
| `release-recorder.sh` | A recorder release file: the engine source, its wasm64 build for Node, packed ([releases](../docs/releases.md)) |
| `release-light-recorder.sh` | The same of the version's light engine, which needs much less memory |
| `light-recorder.patch` | The light recorder's own change, on top of the light engine's patch |
| `pack-recorder.sh` | A recorder build (wasm64 for Node) packed as its release file |
| `recorder-key.sh` | The key a recorder release is kept under: the engine tag and a hash of its inputs (`--light`: the light recorder's) |
| `release-pr-downloader.sh` | A pr-downloader release file: only that submodule of the engine, patched and built natively for amd64 ([releases](../docs/releases.md)) |
| `pr-downloader-key.sh` | The key a pr-downloader release is kept under: the engine tag and a hash of its inputs |
| `pack-replay-tool.sh` | The replay tool's release bundle ([releases](../docs/releases.md)) |
| `replay-tool-files.ts` | The files of the replay tool's release bundle |
| `install-emsdk.sh` | The pinned Emscripten SDK, with the patches of `engine/emscripten/` applied |
| `test-emscripten-sockaddr.sh` | Builds and runs the sockaddr alignment test (`tests/emscripten/sockaddr`) with that SDK |
| `build-wasm-deps.sh` | The engine's dependencies Emscripten has no port for |
| `build-wasm.sh` | The wasm64 engine, for a page or for Node |
| `engine-rehearsal.sh` | Tries our port on an engine release we do not follow: patches, build, sync test, a short battle ([engine-versions](../docs/engine-versions.md)) |
| `fetch-native-engine.sh` | Upstream's own Linux build of a release, its digest checked |
| `run-synctest.sh` | Upstream's sync test with one engine, native or wasm: prints its digest |
| `wasm-headless.sh` | The wasm engine under Node as if it were the native binary |
| `package-engine.sh` | The engine's browser build as it is stored and published |
| `build-web-recorder.sh` | The contribute page's recorder as a site's engine package: the light recorder built, linked for browsers and packed |
| `link-web-recorder.sh` | The recording build for Node linked for browsers: what the contribute page runs |
| `build-brotli.sh` | The contribute page's brotli encoder in WebAssembly (`pages/contribute/brotli/`) |
| `build-site-engine.sh` | The site's engine package from this checkout: engine source, web build and package in a kept folder |
| `engine-surface.sh` | `write` and `check` the engine surface the engine module uses, `engine/recoil/surface.txt` (tools/engine-surface, libclang); fails when a file outside `engine/recoil/` reaches the engine |
| `engine-unit-tests.sh` | build and run the native unit tests of the engine module's engine-free code, `engine/tests/` (the host's compiler, a stand-in for the engine's reads; `ENGINE_TESTS_DIR` keeps the objects between runs) |
| `engine-key.sh` | The site engine's key of one engine version (`ENGINE_VERSION`): the engine tag, the live version and a hash of what the package is made from (`--list`: those files), which leaves out the recorder, the tests and the READMEs of `engine/` |
| `engine-builds.sh` | `check.sh`'s builds of the engine versions whose key was not built before (sourced, not run) |
| `engine-versions.sh` | The engine versions this repository supports (`engine/versions/<tag>/`), oldest first (`--barb`: those with a BARb series; `--light`: those with a light engine; `--default`: the default, `engine/default-version.txt`); the other engine scripts take one as `ENGINE_VERSION`, by default the default |
| `install-texture-tools.sh` | The pinned phone texture encoders (astcenc, etcpak) |
| `install-shader-tools.sh` | The pinned shader validators (naga for WGSL, glslang for GLSL) that `renderer/ts/shader-gen`'s tests run every generated shader through |
| `extract-map.sh` | Unpacks a map archive for the asset readers |
| `build-site.sh` | The static site: pages, bundles, headers |
| `serve-site.sh` | Serves a built or exported site with the dev server |
| `export-watch-site.sh` | A self-contained watch page with one recording |
| `check-site.sh` | Serves a site and loads its pages headless, failing on any failed request or error |
| `check-encoding.sh` | Checks that a data host keeps compressed and plain responses apart |
| `browser-test.sh` | The one entry point that starts or connects to a browser for the test pages |
| `browser-replay.sh` | The wasm engine plays a replay in a page and checks its sync |
| `check-built-site.sh` | The built site before a merge: the skirmish start, the engine page and the landing page, against the published data through a local stand-in, its engine packaged with the 32-bit build where one of the same source is kept |
| `check-engine-viewer.sh` | The engine viewer on the 1v1, headless |
| `renderer-page.sh` | The renderer in a page without an engine: a recording, the golden images, a viewer dump, the two backends compared |
