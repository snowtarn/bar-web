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
| `recorder-amd64.tar.zst` | `scripts/release-pr-downloader.sh` | `VERSION` (the engine's release tag) and `install/pr-downloader`: the downloader of BAR's game content, a native amd64 program. Only the engine's submodule `tools/pr-downloader` is fetched, at the commit the tag pins, patched (`engine/versions/<tag>/pr-downloader.patch`) and built with Ubuntu 24.04's compiler against the static libraries upstream's own build uses; it runs where glibc is 2.38 or newer. The file keeps the name and layout of the earlier native recorder releases, which hold the same program in `install/`, so a manifest may name either |

All are zstd tars with names sorted, no owners and times zero. That does not make the recorder
byte-for-byte reproducible: two builds of one key from different work folders differ in
`spring-headless.wasm` and `.js`, which have paths compiled in, and in `base/*.sdz`, whose zips
hold times. The recorder takes about an
hour to build from nothing; it changes only when the engine does, so it is kept under its own key,
`scripts/recorder-key.sh`: `<engine tag>-<hash>`, the hash over every file it is made from (the
`engine/` folder but the other engine versions' series, Emscripten's version and patches, and the scripts that fetch, build and
pack it). A release whose key is stored already takes that recorder and builds nothing, so one key
always serves one file.

`scripts/release-light-recorder.sh` makes a second recorder, of the version's light engine
([engine/light](../engine/light/README.md)): the same file for the same tool, for a machine with little
memory. Its key is `scripts/recorder-key.sh --light`. No release names it. `scripts/build-web-recorder.sh` links the same build
for the contribute page (docs/site.md).

pr-downloader has a key of its own, `scripts/pr-downloader-key.sh`: `<engine tag>-<hash>`, the hash
over the version's `upstream.txt`, its patch and the script that builds it. It takes under a minute
to build (`scripts/release-pr-downloader.sh <work dir> <out.tar.zst>`), and two builds with the same
compiler give the same bytes. A bar-web release names the one bar-main pins
(`jobs/pr-downloader`), which must be of the recorder's engine tag: a change of the patch or of the
default engine version needs a new one (bar-main's `ship pr-downloader`).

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

Releases are made in bar-main, the project's private jobs repository, by its workflow `bar-web
release` (its `.github/workflows/bar-web-release.yml`) from a commit of this repository, which
becomes `source`: the recorder, on any machine (it is wasm), with a compiler cache; then the replay
tool, the manifest, its signature (the jobs minisign key, the one the job releases are signed with)
and the uploads, each object written only if absent, the manifest last. Where GitHub Actions cannot
run, bar-main's `ship bar-web --local` runs the same steps on one machine.
They are kept in the private bucket `bar-builds`:

```
bar-web/recorders/<recorder key>/recorder-wasm64.tar.zst   by key, shared by every release
bar-web/recorders/<pr-downloader key>/recorder-amd64.tar.zst  pr-downloader (or an earlier native recorder)
bar-web/releases/<version>/replay-tool.tar.zst
bar-web/releases/<version>/release.json(.minisig)          never rewritten
```

This repository has no workflow of its own for these files and publishes them nowhere else:
making a release takes bar-main and its keys. The scripts above that build the files run from a
checkout of this repository alone.

To make a release: push the commit, run bar-main's `ship bar-web` (it releases the commit and
moves the pin, `jobs/bar-web-release`, to the new version), then release the job.
