# Releases

What this repository hands to the hosting as built files, so that nothing downstream needs a
checkout of it: the replay tool and the recorder (the engine's wasm64 build for Node). A release is a version with a signed
manifest (`release.json`) naming its files by SHA-256. The `bar` job's image is built from one
release (bar-main pins its version in one line) and never builds anything of this repository
itself.

## The files

| File | Made by | What it holds |
| --- | --- | --- |
| `replay-tool.tar.zst` | `scripts/pack-replay-tool.sh` | `bar-web/`: `tools/replay` with its runtime packages, every module it imports from the renderer's packages and the pages (the scene package built: `renderer/ts/scene/dist`), the pages' replay data modules (`pages/player/data`, which bar-main's operations tool imports), `scripts/install-texture-tools.sh` with what it reads (`scripts/lib.sh` and `scripts/engine-lib.sh`, `interface/src/definition/version.ts`), and `scripts/wasm-headless.sh` with its Node check (`engine/wasm/node/splat-check.mjs`), which starts the recorder. `node bar-web/tools/replay/src/cli.ts help` runs from it; the list is `scripts/replay-tool-files.ts`'s |
| `recorder-wasm64.tar.zst` | `scripts/release-recorder.sh` | `VERSION` (the engine's release tag) and `build/`, what `scripts/wasm-headless.sh` runs under Node: `spring-headless.js` and `.wasm`, `base/` and `VERSION` again. Built from upstream's tag with the patch series (`scripts/engine-source.sh`) by `scripts/build-wasm.sh` (`WASM_ARCH=wasm64 WASM_ENV=node`, no skirmish AIs), optimised without debug information, the functions' names kept. It runs on any machine with Node 26 |
| `recorder-amd64.tar.zst` | an earlier native recorder release | only its `install/pr-downloader` is used now: the downloader of BAR's game content, a native amd64 program. The manifest names the stored file of the last native recorder release, whose `pr-downloader` patch is this repository's (`engine/versions/2026.09.03/pr-downloader.patch`); a change to that patch needs a new native build of it |

All are reproducible zstd tars (names sorted, no owners, times zero). The recorder takes about an
hour to build from nothing; it changes only when the engine does, so it is kept under its own key,
`scripts/recorder-key.sh`: `<engine tag>-<hash>`, the hash over every file it is made from (the
`engine/` folder but the other engine versions' series, Emscripten's version and patches, and the scripts that fetch, build and
pack it). A release whose key is stored already takes that recorder and builds nothing.

## The manifest

`release.json`, signed with minisign (`release.json.minisig`):

```json
{
  "schema": 2,
  "version": "2026.12.05-r3-e1580a63",
  "source": "<the commit of this repository it was made from>",
  "created": "2026-12-05T10:00:00Z",
  "engine": "2026.09.03",
  "recorder": "2026.09.03-221adc8095897a97",
  "pr-downloader": "2026.09.03-c5d4ec5ab09a3e51",
  "files": {
    "replay-tool": { "key": "bar-web/releases/<version>/replay-tool.tar.zst", "sha256": "…", "size": 0 },
    "recorder-wasm64": { "key": "bar-web/recorders/<recorder key>/recorder-wasm64.tar.zst", "sha256": "…", "size": 0 },
    "pr-downloader-amd64": { "key": "bar-web/recorders/<pr-downloader key>/recorder-amd64.tar.zst", "sha256": "…", "size": 0 }
  }
}
```

A consumer fetches the pair, checks the signature, then fetches each file and checks its size and
SHA-256 before it unpacks anything.

## Where releases are made and kept

While this repository is private, releases are made by bar-main's workflow `bar-web release`
(its `.github/workflows/bar-web-release.yml`) from a code snapshot of this repository (the
`Source:` trailer of the snapshot's commit names the commit it was cut from, which becomes
`source`): the recorder, on any machine (it is wasm), with a compiler cache; then the replay tool, the manifest, its signature (the jobs minisign key, the one the job
releases are signed with) and the uploads, each object written only if absent, the manifest last.
They are kept in the private bucket `bar-builds`:

```
bar-web/recorders/<recorder key>/recorder-wasm64.tar.zst   by key, shared by every release
bar-web/recorders/<native key>/recorder-amd64.tar.zst      the earlier native recorders (pr-downloader)
bar-web/releases/<version>/replay-tool.tar.zst
bar-web/releases/<version>/release.json(.minisig)          never rewritten
```

Once this repository is public, the same files and manifest go to its GitHub Releases (one
release per version, the recorder attached to each), made by a workflow here, and the consumers
fetch them from there.

To make a release: push a snapshot, run `bar-web release` on it, then move bar-main's pin
(`jobs/bar-web-release`) to the version it printed and release the job.
