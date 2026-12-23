import assert from "node:assert/strict";
import { test } from "node:test";
import { factsOfRoom, factsOfSetup, gameClock, gameIdOf, keepGame } from "./game-log.mjs";

const GAME_ID = "0123456789abcdef0123456789abcdef";
const setup = {
  game: "BAR 1",
  map: { name: "Hooked", fileName: "hooked" },
  faction: "Armada",
  playerName: "Amy",
  ais: [{ ai: "BARb", profile: "hard", faction: "Cortex", allyTeam: 1 }],
};

// A game kept in a store of one record, with its clock, state and timer in the test's hands.
function kept(facts = { id: "a1", mode: "solo" }) {
  const state = { frame: 0, desync: false };
  const at = { ms: 1000 };
  const saved = [];
  const page = new EventTarget();
  let tick = null;
  const store = { put: async (record) => saved.push({ ...record }), trim: async () => {} };
  const game = keepGame(store, facts, () => state, {
    clock: () => at.ms,
    every: (fn) => {
      tick = fn;
    },
    stop: () => {
      tick = null;
    },
    page,
  });
  const last = () => saved.at(-1);
  return { game, state, at, page, last, saved, tick: () => tick?.() };
}

test("a game against an AI names both sides", () => {
  assert.deepEqual(factsOfSetup(setup), {
    map: "Hooked",
    game: "BAR 1",
    scenario: null,
    teams: [
      [{ name: "Amy", faction: "Armada", ai: null }],
      [{ name: "BARb, hard", faction: "Cortex", ai: "barb-hard" }],
    ],
    name: "Amy",
    side: 0,
  });
});

test("a room's host names its friends after the AIs", () => {
  const friends = [{ name: "Bob", faction: "Legion", allyTeam: 0, password: "secret" }];
  const { teams } = factsOfSetup({ ...setup, friends });
  assert.deepEqual(teams[0][1], { name: "Bob", faction: "Legion", ai: null });
});

test("a scenario names only us", () => {
  const facts = factsOfSetup({ ...setup, scenario: { id: "002", data: {} } });
  assert.equal(facts.scenario, "002");
  assert.deepEqual(facts.teams, [[{ name: "Amy", faction: "Armada", ai: null }]]);
});

const ROOM = {
  members: [
    { name: "Host", kind: "player", ally: 2, faction: "Armada" },
    { name: "Bob", kind: "player", ally: 0, faction: "Cortex" },
    { name: "Bot1", kind: "ai", ally: 0, faction: "Cortex", opponent: "barb-easy" },
    { name: "Eve", kind: "spectator" },
  ],
};
const BATTLE = { map: "Hooked", game: "BAR 1" };

test("a game on another's server takes its teams from the room, without its watchers", () => {
  const facts = factsOfRoom(ROOM, BATTLE, "Bob");
  assert.deepEqual(
    facts.teams.map((team) => team.map((p) => [p.name, p.ai])),
    [
      [["Host", null]],
      [
        ["Bob", null],
        ["Bot1", "barb-easy"],
      ],
    ],
  );
  assert.equal(facts.side, 1);
  assert.equal(factsOfRoom(ROOM, BATTLE, "Eve").side, null);
  assert.deepEqual(factsOfRoom(undefined, BATTLE, "Bob").teams, []);
});

test("the engine's game id is read from its log, not from a chat line", () => {
  const colour = (code) => `${String.fromCharCode(27)}[${code}m`;
  const line = `${colour(90)}[t=00:00:08.1][f=-000001] ${colour(39)}GameID: ${GAME_ID}`;
  assert.equal(gameIdOf(line), GAME_ID);
  assert.equal(gameIdOf(`[t=00:00:08.1][f=0000100] <Amy> GameID: ${GAME_ID}`), null);
});

test("a game is kept from its start, with its time as it goes", () => {
  const { game, state, at, last, tick } = kept();
  assert.deepEqual([last().started, last().result, last().frame], [1000, null, 0]);
  game.lines(["loading", `[f=-000001] GameID: ${GAME_ID}`]);
  assert.equal(last().gameId, GAME_ID);
  state.frame = 900;
  at.ms = 31_000;
  tick();
  assert.deepEqual([last().ended, last().result, last().frame], [31_000, null, 900]);
});

test("the end is kept, and leaving afterwards does not change it", () => {
  const { game, state, page, last, saved } = kept();
  state.frame = 900;
  game.end("won");
  const writes = saved.length;
  page.dispatchEvent(new Event("pagehide"));
  assert.deepEqual([last().result, last().frame, saved.length], ["won", 900, writes]);
});

test("closing or reloading the page during the game is not quitting it", () => {
  const { page, last } = kept();
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(last().result, "closed");
});

test("a game that went out of sync ends as that", () => {
  const { game, state, last } = kept();
  state.desync = true;
  game.end("won");
  assert.equal(last().result, "desync");
});

test("the game's clock stands at 0 until the game starts", () => {
  assert.equal(gameClock({ latestFrame: () => -1 })(), 0);
  assert.equal(gameClock({ latestFrame: () => 90 })(), 90);
});
