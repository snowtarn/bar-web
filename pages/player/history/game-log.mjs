// The record of one game played or watched in this browser, for every kind of game:
//   id        the page's own, twelve letters and digits
//   mode      solo, room (by link), lobby (a player on BAR's server) or watch (live, there)
//   room      a room by link's id, or null
//   battle    the lobby's battle id, or null
//   gameId    the engine's, by which BAR's site knows the replay, or null before the game has it
//   map, game, engine   the names and the engine's version
//   scenario  a scenario's id, or null
//   teams     [[{name, faction, ai}]] by ally team. ai: a key of skirmish/teams.mjs, or null
//   name      our name
//   side      our ally team's place in teams, or null when we watch
//   started, ended   in ms. ended is the last time seen while the game runs
//   frame     the game's time, 30 frames a second
//   result    one of RESULTS, or null while it runs or when the browser went down with it
// A solo game also has `choices` and `heading`, to play it again.

import { allyTeamsOf, factionsOf, teamNames } from "../skirmish/team-names.mjs";
import { OPPONENTS } from "../skirmish/teams.mjs";
import { allyNumbers } from "../spectate/link-room.mjs";
import { withoutColours } from "../spectate/sync-warning.mjs";

// ended: over without a result for us, a watched game's end among them.
// closed: the page was closed or reloaded, or went elsewhere, during the game.
// desync: whatever we saw last, the game went out of sync before.
export const RESULTS = [
  "won",
  "lost",
  "ended",
  "quit",
  "closed",
  "host-left",
  "disconnected",
  "crash",
  "desync",
];

const SAVE_MS = 30_000;
const GAME_ID = /^(?:\[[^\]]*\]|\s)*GameID: ([0-9a-f]{32})\s*$/;

const aiKey = (slot) =>
  OPPONENTS.find((o) => o.ai === slot.ai && o.profile === slot.profile)?.key ?? slot.ai;

function byAlly(players) {
  const teams = [];
  for (const { ally, ...player } of players) {
    teams[ally] ??= [];
    teams[ally].push(player);
  }
  return Array.from(teams, (team) => team ?? []);
}

// A scenario's other teams are its script's.
function teamsOfSetup(setup) {
  if (setup.scenario) return [[{ name: setup.playerName, faction: setup.faction, ai: null }]];
  const ais = [setup.playerAi, ...setup.ais];
  const allies = allyTeamsOf(setup);
  const factions = factionsOf(setup);
  return byAlly(
    teamNames(setup).map((name, team) => ({
      name,
      faction: factions[team],
      ai: ais[team] ? aiKey(ais[team]) : null,
      ally: allies[team],
    })),
  );
}

// A game this page's own engine serves: solo, or a room's as its host.
export function factsOfSetup(setup) {
  return {
    map: setup.map.name,
    game: setup.game,
    scenario: setup.scenario?.id ?? null,
    teams: teamsOfSetup(setup),
    name: setup.playerName,
    side: 0,
  };
}

// A game on another's server: the hand-over's battle, and the people as the lobby has them.
export function factsOfRoom(room, battle, name) {
  const members = room?.members ?? [];
  const numbers = allyNumbers(members);
  const players = members
    .filter((m) => m.kind === "player" || m.kind === "ai")
    .map((m) => ({
      name: m.name,
      faction: m.faction ?? null,
      ai: m.kind === "ai" ? (m.opponent ?? m.ai ?? "other") : null,
      ally: numbers.get(m.ally),
    }));
  const teams = byAlly(players);
  const side = teams.findIndex((team) => team.some((p) => p.name === name && p.ai === null));
  return {
    map: battle.map,
    game: battle.game,
    scenario: null,
    teams,
    name,
    side: side < 0 ? null : side,
  };
}

export const gameIdOf = (line) => GAME_ID.exec(withoutColours(line))?.[1] ?? null;

// The game's frame from the engine's shared memory, which says -1 before the game starts.
export const gameClock = (reader) => () => Math.max(0, reader.latestFrame());

// Keeps the record up to date until the game ends. `now()` is the game's {frame, desync}.
export function keepGame(
  store,
  facts,
  now,
  { clock = Date.now, every = setInterval, stop = clearInterval, page = globalThis } = {},
) {
  const started = clock();
  const none = { room: null, battle: null, engine: null, gameId: null };
  const record = { ...none, ...facts, started, ended: started, frame: 0, result: null };
  const save = () => {
    record.frame = now().frame;
    record.ended = clock();
    return store.put(record);
  };
  const leave = () => end("closed");
  // The first end counts: leaving the page afterwards does not undo it.
  const end = async (result) => {
    if (record.result) return;
    record.result = now().desync ? "desync" : result;
    stop(timer);
    page.removeEventListener("pagehide", leave);
    await save();
  };
  const timer = every(save, SAVE_MS);
  page.addEventListener("pagehide", leave);
  save().then(() => store.trim());
  return {
    end,
    lines(lines) {
      if (record.gameId) return;
      record.gameId = lines.map(gameIdOf).find(Boolean) ?? null;
      if (record.gameId) save();
    },
  };
}
