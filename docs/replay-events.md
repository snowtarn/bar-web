# A replay's events

The watch page's Events panel lists what happened in a game: losses, fights, builds, gifts and captures, flights by transport and players who went out, with each player's numbers over time. It reads one small JSON file per replay. The file says nothing of how its writer learned of the events, so any writer will do. The format's names and the reader's check are in `pages/player/data/replay-events.mjs`.

## Where the page asks

`GET <replayEvents>/<replay id>`, where `replayEvents` is a path on the site that `site.json` names (`scripts/build-site.sh --replay-events /api/replays/events`). It is off by default: a site that names none is asked nothing and shows nothing (`pages/player/watch/replay-events.mjs`).

The page asks once playback has begun, behind the recording's stream, so the start never waits for it. A 200 with the file adds the panel's button to the playback bar and its marks to the graph. Any other answer, or none, leaves the page as it is. A replay without events is best answered with 204, since a browser writes a 404 to its console by itself. The panel's code is loaded only for a replay that has events.

## The format

`bar-replay-events`, version 1. A reader refuses another format or version as a whole. A list that is missing is empty, and a row that names a unit the table lacks is left out.

- **Frames** are the game's simulation frames, 30 a second.
- **Places** are `x, z` in elmos, whole numbers, both `null` where they are not known.
- **Teams** are the game's team numbers, one for each player or AI. The sides they belong to are not in the file: the page knows them from the recording.
- **Units** are numbers of rows in `units`.
- **Metal** is the sum of the units' costs, a whole number.

| Field | Content |
| --- | --- |
| `format`, `version` | `"bar-replay-events"`, `1` |
| `credit` | optional, `{name, url}` with an https address: shown as a link at the panel's foot |
| `units` | `[internal name, shown name, metal, kind, tier]`: kind is `"factory"`, `"commander"` or `""`, tier is 1 to 3, or 0 where it is not known |
| `lost` | `[frame, team, unit, x, z, by team, by unit]`: the last two `null` where nobody did it |
| `fights` | `[first frame, last frame, x, z, [[team, units, metal], …]]`: losses near each other in time and place, summed, those with a row in `lost` included |
| `built` | `[frame, team, unit, x, z, first]`: the frame it was finished; `first` is left out or one of `factory`, `tier2-factory`, `tier3-factory`, `tier3-unit`, `nuke`, `antinuke`, `fusion`, the player's first of that kind |
| `given` | `[frame, from team, to team, x, z, units, metal, unit]`: `unit` is the dearest of them, whose place it is. Between two sides it is a capture |
| `flown` | `[frame, team, unit, units, transport, x, z, drop frame, x, z]`: the last three are left out where the units were never put down |
| `out` | `[frame, team]` |
| `stats` | `{frames, teams: [{team, metal, damage, killed, lost}]}`: for each team a series as long as `frames` of its totals so far: metal produced, damage dealt, units killed, units lost |

The writer chooses what is worth a row. A game of 70 minutes with 16 players stays well under 100 KB compressed.

## From Gex's answer

`pages/player/data/gex-events.mjs` makes the file from an answer of the game-event API of [Gex](https://github.com/Varunda/gex), an open source service that plays BAR's replays and records what happens in them. `eventsFromGex(answer, {credit})` takes the parsed JSON and returns the file's value. It uses nothing of a browser or of Node, so a Worker can run it. It reads `unitDefinitions`, `unitsCreated`, `unitsKilled`, `unitsGiven`, `factoryUnitCreated`, `transportLoaded`, `transportUnloaded`, `teamDiedEvents` and `teamStats`, each of which may be missing.

What matters is set by constants at the top of the file:

- **Losses** from 500 metal, and every commander's, one by one. All losses together make the fights (`event-fights.mjs`): a loss joins a fight within 1,500 elmos of its middle and 10 seconds of its last loss, and a fight has at least 5 units and 1,000 metal and is told in parts of a minute. Units that were reclaimed, never finished, or removed by the game with a player who is out are no losses.
- **Builds** from 1,000 metal, and each player's firsts whatever they cost. Smaller builds are left out.
- **Gifts** of one player to another within ten seconds are one row.
- **Flights:** a load and its drop are one row, and so are the same transport's loads of one kind of unit within ten seconds. What weighs under 100 metal is left out.
- **Tiers:** a factory's is that of its unit group, and a unit's the lowest among the factories seen making it.

`gex-sample.mjs` makes up a game in the shape of such an answer, for the tests and the interface's demo page (`tests/browser/pages/ui-demo/?events=1`).

## The panel

`pages/player/parts/events/`, made as a page around the player would make it ([interface-guide.md](interface-guide.md), "Parts"); how it looks and behaves is in [interface-guide.md](interface-guide.md), "Events".
