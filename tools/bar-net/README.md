# bar-net

Networking with BAR's multiplayer: a Spring lobby protocol client that lists battles and joins
one as spectator or player, for the online page (through the hosted relay, `tools/bar-relay`) and
for development commands. Node 26, no build step for the tools (`node src/.../cli.ts`); the
lobby for a page is built (`npm run build`, below).

| Path                                               | What                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lobby/protocol.ts`                            | The lobby protocol's lines: parsing (battles, their info, client status), LOGIN, the spectator's battle status, the client's start script                                                                                                                                                                                     |
| `src/lobby/battles.ts`                             | The battle list kept current from the server's lines; which battles a spectator may join                                                                                                                                                                                                                                      |
| `src/lobby/link.ts`, `connection.ts`, `session.ts` | A line link over any byte stream; Node's connections (plain TCP as BAR's lobby offers it, or a relay's `/lobby`); a logged-in session: list, join as spectator, `!joinas spec`, leave                                                                                                                                         |
| `src/lobby/private-room.ts`                        | The lobby's steps of a private room against an AI (`!privatehost`, join, `!boss`, ADDBOT, ready, `!cv start`, `!stop`), with no files or processes                                                                                                                                                                            |
| `src/lobby/public-room.ts`                         | A public room of ours: the empty listed room of a cluster manager's instances that BAR's lobby would take                                                                                                                                                                                                                     |
| `src/web/`                                         | The lobby in a page: a relay's `/lobby` with the page's WebSocket (`relay-link.ts`), and the controller of one spectate or game at a time (`controller.ts`, `lobby-hooks.ts`, the lists: `summary.ts`) with the login from the page (`page-lobby.ts`); built into `dist/web`                                                  |
| `src/lobby/cli.ts`                                 | `bar-lobby list` and `bar-lobby spectate ... --run CMD` (CMD gets the start script's path, and the battle's game version and map in `BATTLE_GAME`, `BATTLE_MAP`; `--prepare CMD` runs before the lock and the join, with the same variables; `--lock FILE` holds a flock from before the join until we have left)             |
| `src/lobby/vs-ai.ts`                               | `bar-lobby vs-ai ... --run CMD`: a private (passworded) game of ours against an AI, as BAR's lobby hosts one: `!privatehost` to a cluster manager, JOINBATTLE with the room's password as a player, `!boss`, ADDBOT SimpleAI, `!cv start`; CMD runs the engine as the player; `!stop` if the game still runs when it has left |
| `scripts/spectate-native.sh`                       | CMD for a native `spring-headless` spectator, with traffic, CPU and memory measured                                                                                                                                                                                                                                           |
| `scripts/prepare-content.sh`                       | `--prepare` CMD: the battle's game version and map onto the dev data host when it lacks them (bar-infra's game-content.sh, bar-main's `ops content`)                                                                                                                                                                          |
| `widgets/quit_after.lua`                           | Leaves a game cleanly after a set wall time                                                                                                                                                                                                                                                                                   |

The account comes from the environment (`BAR_LOBBY_NAME`, `BAR_LOBBY_PASSWORD`,
`BAR_LOBBY_CLIENT_ID`, and `BAR_LOBBY_USERNAME`, which is only scrubbed from logs); give it with
`sops exec-env`. Nothing prints or writes it; logs are scrubbed of it and of the script
password.

`BAR_LOBBY_RELAY=wss://<relay>` (with `BAR_LOBBY_RELAY_ORIGIN`, a page origin the relay allows)
reaches the lobby through a relay's `/lobby` WebSocket (`tools/bar-relay`) instead of TCP.

The lobby protocol sends the MD5 of the password over plain TCP, as BAR's own lobby does: use
it only with an account whose owner accepts that.

## The lobby in a page (`dist/web`)

The online page speaks BAR's lobby protocol itself, through a relay's `/lobby` (`tools/bar-relay`),
with the same code the tools run: `npm run build` compiles `src/web/index.ts` and what it imports
with tsc into `dist/` (`tsconfig.build.json`: the DOM's types and no Node types, so a Node module
in that graph fails the build). check.sh builds it before the pages' checks, as the renderer's
packages; the pages import `tools/bar-net/dist/web/index.js`. The page gives the account (the name
and the password's hash, `passwordHash`: the password never leaves the page) and a client ID it
keeps (`newClientId`), the battle's content step, and whether its engine is connected; it gets
the controller's calls as methods (`PageLobby`: battles, state, spectate, create, join, ready,
start, change, leave, logout) and the route of a game (the game server, our start script, its game and map).

## A game against an AI

`bar-lobby vs-ai` sets up a private game as BAR's lobby does ("Passworded private battle",
BYAR-Chobby's `battle_list_window.lua`), and sends nothing else: a private message `!privatehost`
to a cluster manager (`--manager`, default `Host[EU1]`), which starts a passworded instance and
answers with its name and password; the join as a player with that password; `!boss <us>`;
`ADDBOT` of a Lua AI (`--ai`, default SimpleAI, which runs synced in the game, so no player
hosts it); `!cv start`. Its CMD runs an engine as the player with the start script it is given
(a native `spring-headless`, for instance). If anyone else joins the room, the engine is stopped
and we leave. The online page runs the same steps in the browser (`src/web/`).

## Content on demand

BAR's battles run a game version that changes every two to five days (the rapid tag `byar:test`),
on any of a few hundred maps. A spectate needs both, so they are put on the data host before the
join: the relay's `/content` asks for them (the page's content step), and for the commands here
`--prepare scripts/prepare-content.sh` runs bar-main's `ops content` against the dev bucket (what
it lacks is fetched from BAR's content servers and mirrored; limits and the retention of game
versions in bar-main's `ops/README.md`).

## Joining a room as a player

The page lists the rooms not yet started, with "Join as player" where the room is unlocked and runs
our engine version; a passworded room asks for its password. BAR's lobby (Teiserver) tells nobody
outside a room who is in it (no JOINEDBATTLE for other rooms, at login or later), so the list shows
a room's slots and spectators, empty rooms among them, and a room's players only once joined; a
full room's autohost makes the joiner a spectator, which the page says. The page joins as a player (not ready),
shows the room (players, our team, Ready, Start, Leave) and, once the autohost goes in game, opens
the skirmish page as a player on the game's route. A running battle is only spectated: BAR's
autohost (SPADS) lets a user into a running game as a player only through `!joinas <player>`,
which shares that player's team (`etc/commands.conf` of BAR's SPADS config: `joinAs` allowed in a
running battle), and the page does not offer it.
Quit in a game leaves the game and not its room, as in BAR's lobby (`leaveGame`, `Controller`). While
the game runs on, the room offers the way back into it. Leave in the room leaves the room.
The factions offered in a room are Armada and Cortex, and Legion where the script tags the lobby
sends (`SETSCRIPTTAGS`) have the game option `experimentallegionfaction` on.

## A room of our own

"Create a room" on the page opens a private room on BAR's server as BAR's lobby does
(`!privatehost` to the cluster manager, the room found by its instance, JOINBATTLE with its
password, `!boss <us>`), and the page is its owner. The owner's changes (`src/lobby/room-admin.ts`)
are lines BAR's lobby sends too: `ADDBOT`, `UPDATEBOT` and `REMOVEBOT` for the AIs the site's
engine runs, `!force <player> team <n>` to move a player, `!map <name>`. The same room view serves
a room with friends (they join it by its title and password from BAR's lobby or the page), AIs,
or both. Its Start readies us and opens the game server's route first, and asks the autohost to
start only once the page's engine is connected (the game server quits when no client connects
within 30 s of the start). A game of ours that nobody else plays is stopped once we leave it.

"Create a public room" opens one listed for everyone, also as BAR's lobby does
(`src/lobby/public-room.ts`): no `!privatehost`, but an empty room of the cluster manager's
instances (nobody in it but its autohost, not running, no password, not locked, our engine),
joined as a player, then `!boss <us>` and `!preset custom`. Anyone may join it.

## A room by link

The room page (`/room`, play with friends; apart from the multiplayer page) needs no BAR account: the host's own engine is the game
server. The room is a Durable Object on the site (bar-infra `workers/site/src/rooms.mjs`, the
site's `/rooms/<id>/...`) that only carries traffic: the host's page keeps the room
(`pages/player/spectate/link-room.mjs`) and sends it to the friends, who open the room's link
(`/room/<id>`, the same address for the host and the friends: opening `/room` makes a new room
and shows its link at once) and give a name. At the start the host's skirmish page runs Recoil's game
server (`room=host`), which reaches each friend through the room's socket (a SOCKFS shim,
`pages/player/spectate/worker/room-host.mjs`); a friend's skirmish page plays it as a network game
(`play=1&net=parent`, as a game on BAR's server). Who opens the link during the game can watch it
in the live viewer (`pages/player/spectate/room-watch.mjs`), also a quick match: the host's game
server takes a name it does not know as a spectator and sends them the game from its start. The
host's switch for it is on by default, and a few can watch at once, as each one's catching up is
upload of the host's. `tests/browser/src/link-tour.ts` plays one, or with `--quick` a quick match from Open games, in
two windows of the host machine's Chrome.
