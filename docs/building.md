# Building and checking

Everything runs on Linux (developed on Ubuntu 24.04 arm64) in the workspace `~/bar-web` (`BAR_WEB_ROOT` overrides it): `repos/recoil` (the engine at tag `2026.09.03`), `data/` (downloaded replays, games and maps), `cache/` (ccache, toolchains, npm), `runs/` (output of runs) and `locks/`. Scripts find kept engine builds there by default: `builds/i<version>/wasm64-node/` (the recording build of `scripts/build-recorder.sh`, a wasm64 build with the recorder for Node, for the render interface's layout version `<version>`), used by `replay publish`; `builds/live<version>/wasm64-web/` (a wasm64 build for a page, for the interface's live version `<version>`, used by the engine viewer's scripts; [render-interface.md](render-interface.md), "Versioning"). Each has an environment variable that overrides it (`WASM_BUILD_DIR`, `RECOIL_DIR`).

Prerequisites: Docker (engine builds), Node 26.13.1 or newer, shellcheck, bats, jq, zstd, and the system packages `p7zip-full`, `ninja-build`, `ccache`, `mesa-vulkan-drivers`, `vulkan-tools`, `libvulkan-dev`, `libpng-dev`, `pkg-config`, `libgtest-dev`, `clang-format`, LLVM 23's `libclang1-23` and `libclang-common-23-dev` (from apt.llvm.org: the engine surface check, `scripts/engine-surface.sh`), the X11 development libraries and what `playwright install-deps` adds. The other tools are pinned by their install scripts (`scripts/install-emsdk.sh`, `install-texture-tools.sh`) and the Node packages by their lockfiles. The top-level `Makefile` names the build steps (`make help`); [scripts/README.md](../scripts/README.md) lists the scripts, and the replay tool runs as `node tools/replay/src/cli.ts <command>` (`help` lists the commands).

## Build the engine

```sh
scripts/build-native.sh [cmake_flag...]
```

Use this rather than upstream's `docker-build-v2/build.sh`. The wrapper waits for one of two build slots (`scripts/with-build-slot.sh`, at most two heavy builds at once on the machine) and links the engine's ccache to `cache/ccache/<platform>`. The result is in `$RECOIL_DIR/build-arm64-linux/install/` (`RECOIL_DIR` defaults to `repos/recoil`); build experiments in another engine worktree with `RECOIL_DIR=...`. Other builds have their own scripts, also through the slots: `build-wasm-deps.sh` and `build-wasm.sh` (the wasm engine, after `install-emsdk.sh`), `build-recorder.sh` (the wasm engine that records).

## The engine patch series

Our engine edits ([seams.md](seams.md)) are kept as files, one series per supported engine version in `engine/versions/<tag>/`: `recoil.patch`, `streflop.patch` and `pr-downloader.patch`, plain diffs against the upstream release tag the folder's `upstream.txt` names and the submodule commits that tag pins (BARb's series in `engine/barb/<tag>/`). The scripts work on one version, `ENGINE_VERSION`, by default the one `engine/default-version.txt` names; `scripts/engine-versions.sh` lists them. To support a new upstream release, copy the newest folder to the new tag, set its `upstream.txt`, and fix what no longer applies (`scripts/engine-patches.sh check`). One recipe for every platform: x86-64 builds apply the same series (the wasm seams are inert natively, and S22 gives x86-64 the result it already had).

```sh
scripts/engine-patches.sh apply <checkout of the tag, submodules updated>   # git apply --index in each repository
scripts/engine-patches.sh check <engine clone>                                # tests that each patch applies to the pinned commits
```

`scripts/check.sh` runs the check against `repos/recoil` (it fails when a patch no longer applies to the tag). Build the patched checkout through `scripts/export-tree.sh` so that it reports the release version.

The series is self-contained: besides the seams it adds the wasm platform (`rts/System/Platform/Wasm/`), the toolchain file and the wasm build logic (`rts/build/cmake/Wasm/`) and one hook for outside code (`RECOIL_EXTRA_MODULES`) as new files of the engine tree. A patched tree (`scripts/engine-source.sh <dir>` makes one: upstream's tag cloned, the series applied) therefore builds a plain headless wasm64 engine without this repository, with an activated emsdk and a prefix holding DevIL's `libIL` and curl's headers for wasm64 (`scripts/build-wasm-deps.sh` makes one):

```sh
cmake -S "$SRC" -B <build> -G Ninja -DCMAKE_TOOLCHAIN_FILE="$SRC/rts/build/cmake/Wasm/Toolchain.cmake" \
  -DRECOIL_WASM_ARCH=wasm64 -DRECOIL_WASM_DEPS=<deps prefix> -DAI_TYPES=NONE
cmake --build <build> --target engine-headless        # <build>/spring-headless.js and .wasm, for Node (RECOIL_WASM_ENV=web: for a page)
```

That engine has no render interface and no recorder. Ours is the same call with `-DRECOIL_EXTRA_MODULES=<bar-web>/engine` (the module `engine/RecoilModule.cmake`), which `scripts/build-wasm.sh` passes.

## Rebuild the engine the site serves

The site serves a build of the Recoil engine (GPL-2.0-or-later): upstream's source at the tag named in `engine/versions/<tag>/upstream.txt`, plus that version's patch series, plus the code in `engine/` that the patched build compiles in. To make it yourself, from a clone of this repository:

```sh
SRC=${BAR_WEB_ROOT:-$HOME/bar-web}/repos/recoil
scripts/install-emsdk.sh && scripts/build-wasm-deps.sh                     # the pinned toolchain and the engine's wasm dependencies
git clone --branch 2026.09.03 --recurse-submodules https://github.com/beyond-all-reason/RecoilEngine.git "$SRC"   # the url and tag of upstream.txt
git -C "$SRC" rev-parse HEAD                         # must print the commit of upstream.txt
scripts/engine-patches.sh apply "$SRC"               # refuses a checkout that is not at that commit
scripts/export-tree.sh "$SRC" <export>               # a copy that reports the release version
WASM_LTO=1 WASM_ARCH=wasm64 WASM_ENV=web WASM_AIS=nullai RECOIL_DIR=<export> WASM_BUILD_DIR=<dir> scripts/build-wasm.sh
WASM_LTO=1 WASM_ARCH=wasm32 WASM_ENV=web WASM_AIS=nullai RECOIL_DIR=<export> WASM_BUILD_DIR=<dir32> scripts/build-wasm.sh
WASM_BUILD_DIR=<dir> scripts/package-engine.sh --wasm32 <dir32> --out <dir>   # the package a site build names with --engine
WASM_LTO=1 WASM_ARCH=wasm64 WASM_ENV=web WASM_AIS=barb RECOIL_DIR=<export> WASM_BUILD_DIR=<barb dir> scripts/build-wasm.sh
WASM_LTO=1 WASM_ARCH=wasm32 WASM_ENV=web WASM_AIS=barb RECOIL_DIR=<export> WASM_BUILD_DIR=<barb dir32> scripts/build-wasm.sh
BARB_WASM_BUILD_DIR=<barb dir> scripts/package-engine.sh --barb --wasm32 <barb dir32> --out <dir> # the one it names with --engine-barb
```

A package carries both architectures: the wasm64 build, and the wasm32 build of the same engine (its script and wasm under `wasm32/`, the manifest's `wasm32`) for browsers without 64-bit WebAssembly memory, such as Safari; the engine's data files are shared ([engine-port.md](engine-port.md), "The 32-bit build").

The site's packages are built with link-time optimization (`WASM_LTO=1`, the engine's `RECOIL_WASM_LTO`): measured on an earlier recording of the `standard` benchmark battle, the simulation ran about 12 % faster for wasm64 and 15 % for wasm32, for a link of about 80 seconds each. To compare two builds, use the benchmark of [testing.md](testing.md), "The simulation's speed". The headless GL and SDL stubs stay out of it (the comment in `rts/build/cmake/Wasm/RecoilWasm.cmake` says why). `build-wasm.sh` leaves it off unless asked, for quick local builds; `build-site-engine.sh` turns it on unless `WASM_LTO=0`, which is only for local iteration (`WASM_LTO=0 scripts/build-local-engine.sh`), never for a package that is published.

The wasm builds share one compiler cache, `cache/ccache/wasm` (up to 15 GiB). `build-site-engine.sh` copies `engine/` into its work folder beside the engine source and the builds, so a build in the same work folder from another checkout compiles from the cache. The compiler sees each folder of the building machine renamed (`-ffile-prefix-map`: the engine source as `/recoil`, the module as `/module`, the build as `/build`, the dependencies as `/deps`, emsdk as `/emsdk`), so `__FILE__` and the names of lambdas carry no path of the machine, and the install prefix, which is only the engine's built-in data folder, is `/opt/recoil`. `build-site-engine.sh` fails a build whose wasm, stripped as the package carries it, still names its work folder, the checkout or the workspace.

The submodules must be at the commits the tag pins (`--recurse-submodules` does that). `scripts/build-site-engine.sh --work <dir> --out <dir>` runs these steps (both architectures) for the site's engine in one kept folder, cloning from the local clone (`ENGINE_MIRROR`, default `repos/recoil`) instead of upstream; `scripts/engine-key.sh` names its inputs, so a deploy builds a new package only when the key changes. `scripts/build-native.sh` builds the same patched checkout natively.

## Build the engine for a page

```sh
WASM_ARCH=wasm64 WASM_ENV=web WASM_AIS=nullai RECOIL_DIR=<export> WASM_BUILD_DIR=<dir> scripts/build-wasm.sh
```

`WASM_AIS` names the build's variant: `none` (no AI), `nullai` (NullAI: the engine the site serves) or `barb` (NullAI and BARb: the engine+BARb build, which the play pages load for every game where the site has it, since a lobby or a room may give our engine a BARb to run; the replay pages keep the plain one; kept as `builds/live<version>/wasm64-web-barb/`, `barb_web_build_dir` in `scripts/engine-lib.sh`, `BARB_WASM_BUILD_DIR` overrides it). The recorder never links BARb.

`<export>` is an engine branch copied by `scripts/export-tree.sh` (so the build reports the release version, which replays check), with its submodules initialised recursively (lunasvg and pr-downloader have their own). NullAI is linked statically for replays with AI players. The engine viewer's scripts (`browser-replay.sh`, `check-engine-viewer.sh`) use `WASM_BUILD_DIR`, else the build kept for the live version the repository reads, `builds/live<version>/wasm64-web/` (`web_build_dir` in `scripts/engine-lib.sh`); a new web build for a new live or layout version is linked there.

## The sync test

Upstream's sync test (`test/synctest/` in the engine tree, its game and map pinned in upstream's `synctest.yml`) plays 2,000 frames and writes a digest over every frame's checksum; the reference digest for the 2026.09.03 engine is `45HHaDi2M2muWmK++fnFOA==`. `scripts/run-synctest.sh <spring-headless> <engine source> <out-dir>` runs it and prints the digest, with `scripts/wasm-headless.sh` as the `spring-headless` for the wasm engine. An engine run uses about 5 GB of memory: run one at a time and check `free -g` first.

## Try a new engine release

```sh
node pages/drift/engine-cli.mjs           # the releases we do not follow, and whether our patches apply to the newest
scripts/engine-rehearsal.sh 2026.11.12    # whether the port works on one
```

`engine-rehearsal.sh` works in a folder of its own under `runs/`, changes nothing of the repository or the kept builds and publishes nothing. It prints a line per step and stops at the first that fails: the patches, the wasm64 build for Node, the sync test against upstream's own build of the release (`scripts/fetch-native-engine.sh`, `scripts/run-synctest.sh`), and a short battle that upstream's build records and ours plays with the recorder on, compared frame by frame. It needs 20 GB of free disk and 8 GB of memory, and takes a build's time and about five minutes. It leaves out what only a page has: the page build, wasm32 and the engine with BARb. Where all steps pass, copying the series to a folder for the new release ("The engine patch series") is what supports it.

## Run the checks

```sh
scripts/check.sh
```

It builds the engine only after a change to what an engine package is made from; [testing.md](testing.md) lists what it runs and the other suites.
