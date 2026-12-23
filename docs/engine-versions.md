# Support a new engine release

Upstream releases the engine often, and BAR's launcher moves to one of those releases when BAR chooses. A replay or a game plays only on its own engine version, so the site needs a version before BAR's players run it. What a version is made of is in [engine/README.md](../engine/README.md).

A folder in `engine/versions/` is what adds a version: the site then lists it, a deploy asks for its packages and the full check builds it. So keep a series that BAR does not run yet on a branch.

## 1. See what is new

```sh
node pages/drift/engine-cli.mjs    # newer releases, the launcher's engines, whether our newest patches apply
```

## 2. Try the port

```sh
scripts/engine-rehearsal.sh <tag>
```

It works in a folder of its own under `runs/`, changes nothing of the repository or the kept builds and publishes nothing. It prints a line per step and stops at the first that fails:

1. the patches of our newest series (`ENGINE_VERSION` names another),
2. the wasm64 build for Node,
3. the sync test against upstream's own build of the release (`scripts/fetch-native-engine.sh`, `scripts/run-synctest.sh`),
4. a short battle that upstream's build records and ours plays with the recorder on, compared frame by frame.

It needs 20 GB of free disk and 8 GB of memory. `NINJA_FLAGS="-k 0"` compiles on after an error and shows them all. It leaves out what only a page has: the page build, wasm32 and the engine with BARb (step 4 below).

## 3. Write the series

```sh
cp -r engine/versions/<newest> engine/versions/<tag>    # then its upstream.txt: the tag and its commit
cp -r engine/barb/<newest> engine/barb/<tag>
git -C <engine clone> fetch https://github.com/beyond-all-reason/RecoilEngine.git tag <tag>   # repos/recoil: without the tag, the check leaves the version out
ENGINE_VERSION=<tag> scripts/engine-patches.sh check <engine clone>
ENGINE_VERSION=<tag> scripts/barb-patch.sh check <engine clone>
```

Where a patch needs a change, commit the patched tree to a branch of an engine clone and write the patches from it with `scripts/engine-patches.sh export`. Prefer inserted lines to changed ones ([seams.md](seams.md)). Then run the rehearsal again: it takes the release's own series once there is one.

The other versions keep their keys and their packages, as long as only the new folders change. A change in `engine/recoil/`, which every version compiles, gives all of them new keys and needs new packages for all.

## 4. Build and play the page packages

```sh
ENGINE_VERSION=<tag> scripts/build-site-engine.sh --work <dir> --out <packages>           # wasm64 and wasm32
ENGINE_VERSION=<tag> scripts/build-site-engine.sh --barb --work <dir> --out <packages>    # the same with BARb
WASM_BUILD_DIR=<dir>/<tag>/build-wasm64-web scripts/browser-replay.sh --headless --speed 20 \
  --reference <rehearsal>/battle/benchmark-standard.checksums.txt \
  <rehearsal>/battle/benchmark-standard.sdfz <out>    # the rehearsal's battle in a page, every frame's checksum compared
```

`--view wasm=32` with `WASM32_BUILD_DIR=<dir>/<tag>/build-wasm32-web` plays it with the 32-bit build. A clone without the release's tag needs `ENGINE_MIRROR=` (empty) for the builds: the source then comes from upstream. Keep 10 GB of disk free.

`scripts/check-built-site.sh` with these builds (`WASM_BUILD_DIR`, `BARB_WASM_BUILD_DIR` and their `WASM32_` forms) plays the skirmish pages, one of them against BARb. Its engine replay fails until the data host has a replay of the release.

## 5. Once BAR's launcher starts it

1. Rebase the branch with the series and run `scripts/check.sh`. `tools/replay/src/publish/recording.test.ts` fails on a new series, since it is a source of the recordings: enter the fingerprint it prints, and leave the recordings' version alone (no recording of another engine changes).
2. Publish both packages of step 4 under their keys, `ENGINE_VERSION=<tag> scripts/engine-key.sh` and the same with `--barb` (the infrastructure repository's `publish-engine.sh --key <key>`). A deploy refuses a version without them. Build them again first if the key changed since.
3. Merge, then deploy as usual. The site lists every version it has a package of.
4. When most players run it, name it in `engine/default-version.txt`. Our own games and the recorder follow it ([releases.md](releases.md)), so this needs a new pr-downloader and a new release too.

A version BAR no longer starts can go: remove its folders. Its replays then no longer play in the engine page, recordings do.

## What it takes

Measured with a warm compiler cache; the builds take longer with a cold one.

| Step | Time |
| --- | --- |
| The rehearsal | 8 minutes: patches 1, build 3, sync test 2, battle 2 |
| The packages, plain and with BARb | 14 minutes |
| The battle in a page | 3 minutes for each width |
| The skirmish pages | 5 minutes |
| The version's builds in the full check | 15 to 25 minutes, once per key |

## What usually breaks

- **A patch no longer applies.** Upstream changed the lines around an edit, most often in the CMake files.
- **The headless stubs.** Upstream's `rts/lib/headlessStubs/` lags behind the engine's use of SDL and GL: a missing stub fails the link, and a stub of ours that upstream has added since fails the compiler with `redefinition of`. Drop ours in that series alone.
- **An engine declaration our module uses changed.** Only `engine/recoil/` reaches the engine, and `engine/recoil/surface.txt` lists all it uses.
- **A new platform `#if` or library lookup** without a branch for wasm. The seams of the same kind are in [seams.md](seams.md).
- **The checksums differ.** The rehearsal names the first frame. Look at floating-point conversions out of range and at uninitialised padding first (S18 and S22 in [seams.md](seams.md)).
