# The replay tool

One Node package for everything a replay goes through on its way to the site: fetching it from BAR's replay service, recording it with the engine, encoding the recording, its statistics, phone textures and thumbnail, publishing it into an out root, and the index. Run it as `node tools/replay/src/cli.ts <command>` after `make replay`; `help` lists the commands, and each command's module starts with its usage. Scripts call it through `replay_tool` in `scripts/lib.sh`. The whole flow is in [docs/pipeline.md](../../docs/pipeline.md).

| Folder          | Commands                                                     | What it holds                                                                                                     |
| --------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `src/fetch/`    | `fetch`                                                      | A replay, its game version and its map from BAR's services                                                        |
| `src/record/`   | `record`, `expect`, `verify`                                 | The engine run with the recorder, its prechecks and the sync checks                                               |
| `src/encode/`   | `encode`, `assets`, `raw-header`, `dump`                     | A recording from the recorder's raw file, the asset list, and reading a raw file                                  |
| `src/stats/`    | `stats`                                                      | Statistics, chat and the players' cameras                                                                         |
| `src/textures/` | `textures`, `add-textures`                                   | The phone texture set (ASTC and ETC2)                                                                             |
| `src/publish/`  | `key`, `thumbnail`, `assemble`, `cursors`, `add-previews`    | The published folder: its key, side files and publish manifest                                                    |
| `src/pipeline/` | `publish`                                                    | Every step of one replay, resumable                                                                               |
| `src/process/`  | `process`                                                    | One replay to its stream on any machine: fetched, recorded, encoded, into a folder or bucket                      |
| `src/index/`    | `index`                                                      | The replay index and the paged lists                                                                              |
| `src/bench/`    | `benchmark-make`, `benchmark`                                | A benchmark replay and the simulation's speed on it ([docs/testing.md](../../docs/testing.md))                    |
| `src/packs/`    | `packs`                                                      | A game version's files in packs, those that skirmishes open first ([docs/engine-port.md](../../docs/engine-port.md)) |
| `src/common/`   |                                                              | Helpers the commands share                                                                                        |

`npm test` runs the unit tests, `npm run lint` the lints; `scripts/check.sh` runs both.

## A replay's stream on your own machine

`process` takes one replay from its id, link or `.sdfz` file to its stream, on Linux, macOS or
Windows, with Node and BAR's content downloader and nothing else:

1. Node 26 or newer, and a checkout of this repository: `npm ci` in `tools/replay`, then
   `npm ci` and `npm run build` in `renderer/ts/scene` (`make replay` does both where make is).
2. The recorder: the engine built for Node with the recorder in it. Download a published one
   (a `.zip` or `.tar.zst` with a `SOURCE.txt` beside it naming the source it was built from),
   or build it with `scripts/release-recorder.sh` (docs/building.md). Its engine version must be
   the replay's.
3. pr-downloader, which fetches the game version and the map: the one in a BAR install
   (`pr-downloader.exe` on Windows), or one built with the engine.

```sh
node tools/replay/src/cli.ts process --recorder <recorder.zip, its folder or its address> \
  --pr-downloader <pr-downloader> --out streams <replay id, link or file>
```

The stream goes to `streams/<replay id>/`. The workspace (`--root`, default `~/bar-web`) keeps
BAR's content, fetched replays, the unpacked recorder and each run, so a second replay on the
same game version fetches only what it lacks, and a run that stopped is not recorded again.
`--out s3://<bucket>/<prefix> --endpoint <S3 address>` writes to a bucket instead (Cloudflare
R2's address is `https://<account id>.r2.cloudflarestorage.com`), with the bucket's keys in
`AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Every option can live in a JSON file given
with `--config`: `{"recorder": "...", "prDownloader": "...", "root": "...", "out": "..."}`.
A big game needs several GB of memory: the engine is wasm64.
