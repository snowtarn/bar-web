import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backToRoom,
  endRoomGame,
  leaveNetGame,
  netGameFrom,
  netHeading,
  onceBegun,
  roomHostFrom,
  sideOfPlayer,
  wayOut,
} from "./net-game.mjs";

const params = (query) => new URLSearchParams(query);

test("a local skirmish's address names no network game", () => {
  assert.equal(netGameFrom(params("start=1")), null);
});

test("net=parent takes the game from the online page: its socket, script, battle and content", () => {
  const game = {
    socket: "wss://relay.example/game?host=1.2.3.4&port=8452",
    script: "[GAME]{}",
    battle: { game: "g", map: "m" },
    content: "https://live.example/content/",
  };
  const online = { game, lobby: {}, back: () => {} };
  const net = netGameFrom(params("net=parent&play=1&ai=SimpleAI"), {
    parent: { barOnline: online },
  });
  assert.equal(net.online, online);
  assert.equal(net.ai, "SimpleAI");
  assert.deepEqual(net.request, {
    spectate: game.socket,
    play: true,
    handover: { script: "[GAME]{}", battle: { game: "g", map: "m" } },
  });
  assert.deepEqual(net.source, { kind: "http", base: "https://live.example/content" });
  assert.match(netHeading(net).lines[0], /relay/);
  assert.equal(net.byLink, false);
  const byLink = { game: { ...game, byLink: true }, lobby: {}, back: () => {} };
  assert.equal(
    netGameFrom(params("net=parent&play=1"), { parent: { barOnline: byLink } }).byLink,
    true,
  );
});

test("a network game's content falls back to the site's stores (a room's map the live store lacks)", () => {
  const game = {
    socket: "wss://r/game",
    script: "",
    battle: {},
    content: "https://live.example/content/",
  };
  const win = { parent: { barOnline: { game, lobby: {}, back: () => {} } } };
  const site = {
    kind: "http",
    base: "https://data.example/content/",
    fallbacks: ["https://prod.example/content/"],
  };
  assert.deepEqual(netGameFrom(params("net=parent&play=1"), win, site).source, {
    kind: "http",
    base: "https://live.example/content",
    fallbacks: ["https://data.example/content/", "https://prod.example/content/"],
  });
});

test("a room joined as a player names no AI", () => {
  assert.equal(netHeading({ ai: null }).subtitle, "A game on BAR's server");
});

test("a room by link's game is the host's, not BAR's server's", () => {
  const heading = netHeading({ ai: null, byLink: true });
  assert.equal(heading.title, "Play with friends");
  assert.doesNotMatch(heading.lines.join(" "), /BAR's server|relay/);
});

test("play=1 outside the online page's frame is refused", () => {
  assert.throws(() => netGameFrom(params("play=1"), {}), /net=parent/);
});

test("the loading screen names the AI as BAR's lobby does", () => {
  assert.equal(netHeading({ ai: "BARb" }).subtitle, "You against BARbarian AI");
  assert.equal(netHeading({ ai: "SimpleAI" }).subtitle, "You against SimpleAI");
});

test("the player's team and ally team are LuaUI's", async () => {
  const source = { request: async () => JSON.stringify({ team: 2, allyTeam: 1 }) };
  assert.deepEqual(await sideOfPlayer(source), { team: 2, allyTeam: 1 });
  const silent = { request: async () => "{}" };
  await assert.rejects(sideOfPlayer(silent), /team/);
  const teamOnly = { request: async () => JSON.stringify({ team: 2 }) };
  await assert.rejects(sideOfPlayer(teamOnly), /team/);
});

test("a room's host takes the setup and the room's socket from its room's page", () => {
  const host = { setup: { game: "g" }, socket: "wss://site/rooms/abcdefghijklmnop/host-game" };
  const parent = { barRoom: { host } };
  const win = { parent };
  const hosted = roomHostFrom(new URLSearchParams("room=host"), win);
  assert.deepEqual([hosted.setup, hosted.socket], [host.setup, host.socket]);
  assert.equal(roomHostFrom(new URLSearchParams(""), win), null);
  assert.throws(
    () => roomHostFrom(new URLSearchParams("room=host"), { parent: {} }),
    /room's frame/,
  );
});

test("a room's host goes back to its room page's frame's way back", () => {
  let backs = 0;
  const host = { setup: {}, socket: "wss://site/rooms/r/host-game", room: "r" };
  const win = { parent: { barRoom: { host }, barOnline: { back: () => backs++ } } };
  const hosted = roomHostFrom(new URLSearchParams("room=host"), win);
  assert.equal(hosted.roomId, "r");
  hosted.back();
  assert.equal(backs, 1);
});

test("a game has begun with its first frame, told once", () => {
  let frame = 0;
  let told = 0;
  const timers = new Set();
  const every = (run) => {
    timers.add(run);
    return run;
  };
  const tick = () => {
    for (const run of [...timers]) run();
  };
  onceBegun(
    () => frame,
    () => told++,
    { every, stop: (run) => timers.delete(run) },
  );
  tick();
  assert.equal(told, 0);
  frame = 1;
  tick();
  tick();
  assert.equal(told, 1);
});

test("a hosted game's end is told to its room's lobby", () => {
  let told = 0;
  const host = { setup: {}, socket: "wss://site/rooms/r/host-game" };
  const lobby = { gameOver: () => told++ };
  const win = { parent: { barRoom: { host }, barOnline: { lobby } } };
  roomHostFrom(new URLSearchParams("room=host"), win).gameOver();
  assert.equal(told, 1);
});

test("back to the room: the engine quits, then the frame closes; nothing leaves the room", async () => {
  const done = [];
  const channel = { action: (lines) => done.push(...lines) };
  await backToRoom(() => done.push("back"), { channel, engineDone: Promise.resolve() });
  assert.deepEqual(done, ["quitforce", "back"]);
});

test("quitting a game on BAR's server leaves the game, not its room", async () => {
  const done = [];
  const channel = { action: (lines) => done.push(...lines) };
  const lobby = { leaveGame: async () => done.push("leave-game") };
  const net = { online: { lobby, back: () => done.push("back") } };
  await leaveNetGame(net, { channel, engineDone: Promise.resolve() });
  assert.deepEqual(done, ["quitforce", "leave-game", "back"]);
});

test("a failed game leads back to its room, on BAR's server by leaving the game", async () => {
  const done = [];
  const lobby = { leaveGame: async () => done.push("leave-game"), ended: () => done.push("ended") };
  const frame = (game) => ({
    parent: { barOnline: { game, lobby, back: () => done.push("back") } },
  });
  const room = wayOut(new URLSearchParams("room=host"), frame(null));
  assert.equal(room.label, "Back to the room");
  assert.equal(wayOut(new URLSearchParams("play=1"), frame({ byLink: true })).label, room.label);
  const quick = { parent: { barOnline: { lobby, backLabel: "Back to Open games" } } };
  assert.equal(wayOut(new URLSearchParams("room=host"), quick).label, "Back to Open games");
  const lobbyGame = wayOut(new URLSearchParams("play=1"), frame({}));
  assert.equal(lobbyGame.label, "Leave game");
  await lobbyGame.run();
  assert.deepEqual(done, ["leave-game", "back"]);
  assert.equal(wayOut(new URLSearchParams("map=x"), frame(null)), null);
});

test("only the host's failure ends the room's game", () => {
  let ends = 0;
  const win = { parent: { barOnline: { game: null, lobby: { ended: () => ends++ } } } };
  endRoomGame(new URLSearchParams("play=1"), win);
  assert.equal(ends, 0);
  endRoomGame(new URLSearchParams("room=host"), win);
  assert.equal(ends, 1);
});
