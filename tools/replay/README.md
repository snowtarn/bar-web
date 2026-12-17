# The replay tool

One Node package for everything a replay goes through on its way to the site: fetching it from BAR's replay service, recording it with the engine, encoding the recording, its statistics, phone textures and thumbnail, publishing it into an out root, and the index. Run it as `node tools/replay/src/cli.ts <command>` after `make replay`; `help` lists the commands, and each command's module starts with its usage. Scripts call it through `replay_tool` in `scripts/lib.sh`. The whole flow is in [docs/pipeline.md](../../docs/pipeline.md).

| Folder          | Commands                                  | What it holds                                                                               |
| --------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/fetch/`    | `fetch`                                   | A replay, its game version and its map from BAR's services                                  |
| `src/record/`   | `record`, `expect`, `verify`              | The engine run with the recorder, its prechecks and the sync checks                         |
| `src/encode/`   | `encode`, `assets`, `raw-header`, `dump`  | The stored format's tiers from a raw recording, the asset list, and reading a raw recording |
| `src/stats/`    | `stats`                                   | Statistics, chat and the players' cameras                                                   |
| `src/textures/` | `textures`, `add-textures`                | The phone texture set (ASTC and ETC2)                                                       |
| `src/publish/`  | `key`, `thumbnail`, `assemble`, `cursors` | The published folder: its key, side files and publish manifest                              |
| `src/pipeline/` | `publish`                                 | Every step of one replay, resumable                                                         |
| `src/index/`    | `index`                                   | The replay index and the paged lists                                                        |
| `src/common/`   |                                           | Helpers the commands share                                                                  |

`npm test` runs the unit tests, `npm run lint` the lints; `scripts/check.sh` runs both.
