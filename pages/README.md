# Pages

The site's pages as packages, one folder each; `packages.json` names them, what each uses and what it offers the tools, and `scripts/check.sh` keeps those boundaries (`site/package-boundaries.ts`). What each package holds is in [docs/site.md](../docs/site.md), "Packages"; the interface itself in [docs/interface-guide.md](../docs/interface-guide.md).

| Folder     | What it is                                                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing/` | The landing page: the replay list, its orders, filters and cards                                                                                                                              |
| `player/`  | The replayer: the watch page (`watch/`), the engine viewer (`viewer/`, `replay/`), the skirmish page (`skirmish/`, its features in `features/`), and their interface, sound, cursors and data |
| `ui/`      | The one style and the components both pages use                                                                                                                                               |
| `shared/`  | Data helpers both pages use: the site's configuration, addresses, replay lookup, settings                                                                                                     |
| `usage/`   | Usage statistics and the error watch ([docs/telemetry.md](../docs/telemetry.md))                                                                                                              |
| `drift/`   | What BAR or the engine released that we do not follow yet: a [newer game](#a-new-bar-game), a [newer engine](#a-new-engine-release)                                                           |
| `site/`    | The site builder (`make site`, `scripts/build-site.sh`) and the import checks                                                                                                                 |

`npm test` runs the pages' unit tests and `npm run lint` their lints; the browser tests are in `tests/browser/`.

## A new BAR game

Skirmishes and rooms play a pinned game (`player/data/pinned-game.mjs`); online battles play whatever game BAR's server runs. A newer game can drop a widget the player lists, or change what a panel calls, without any check failing. To compare BAR's newest game with the pinned one, or a named one:

```sh
node pages/drift/cli.mjs
node pages/drift/cli.mjs "Beyond All Reason test-32071-e1cbffe"
```

It downloads the two packages' lists and the Lua files involved (a few MB, kept in memory) and runs nothing. It reads names from the files' text, so it cannot tell whether a panel works: after `BREAKS`, or before moving the pin, play a skirmish with that game. Exit status 1 when something breaks.

## A new engine release

We carry patches for the releases in `engine/versions/`; upstream releases more often, and BAR's launcher moves to one of those releases when BAR chooses. To list the newer releases, see which engine each of the launcher's setups starts, and try our newest patches on the newest release or a named one:

```sh
node pages/drift/engine-cli.mjs
node pages/drift/engine-cli.mjs 2026.11.10
ENGINE_VERSION=2026.09.03 node pages/drift/engine-cli.mjs
```

It reads the launcher's public configuration, fetches the one commit and the submodules it pins into a temporary directory that borrows the objects of the engine clone (`RECOIL_DIR`), and removes it afterwards. It builds nothing: patches that apply can still fail to compile or desync. `scripts/engine-rehearsal.sh <release>` tries that. Exit status 1 when a patch does not apply or the launcher starts an engine we have no patches for.
