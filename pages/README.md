# Pages

The site's pages as packages, one folder each; `packages.json` names them, what each uses and what it offers the tools, and `scripts/check.sh` keeps those boundaries (`site/package-boundaries.ts`). What each package holds is in [docs/site.md](../docs/site.md), "Packages"; the interface itself in [docs/interface-guide.md](../docs/interface-guide.md).

| Folder     | What it is                                                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing/` | The landing page: the replay list, its orders, filters and cards                                                                                                                              |
| `player/`  | The replayer: the watch page (`watch/`), the engine viewer (`viewer/`, `replay/`), the skirmish page (`skirmish/`, its features in `features/`), and their interface, sound, cursors and data |
| `ui/`      | The one style and the components both pages use                                                                                                                                               |
| `shared/`  | Data helpers both pages use: the site's configuration, addresses, replay lookup, settings                                                                                                     |
| `usage/`   | Usage statistics and the error watch ([docs/telemetry.md](../docs/telemetry.md))                                                                                                              |
| `site/`    | The site builder (`make site`, `scripts/build-site.sh`) and the import checks                                                                                                                 |

`npm test` runs the pages' unit tests and `npm run lint` their lints; the browser tests are in `tests/browser/`.
