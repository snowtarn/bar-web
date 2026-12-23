import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { BattleView } from "../lobby/battles.ts";
import {
  Controller,
  type GameHooks,
  type Hooks,
  type JoinHooks,
  type LobbyLike,
  NOT_BOSS,
  PUBLIC_TAKEN,
} from "./controller.ts";

const BATTLE = {
  id: 7,
  founder: "Host",
  ip: "1.2.3.4",
  port: 8452,
  maxPlayers: 16,
  passworded: false,
  engineName: "Recoil",
  engineVersion: "2026.09.03",
  mapName: "Map",
  title: "Title",
  gameName: "Game",
  spectatorCount: 1,
  locked: false,
  running: true,
  users: [],
} satisfies BattleView;

// A lobby whose idle() moves a fake clock and records what we sent.
class FakeLobby implements LobbyLike {
  now = 0;
  sent: string[] = [];
  boss = true; // whether the autohost makes us the boss of our room
  battle: BattleView | undefined = BATTLE;
  battles = { get: (id: number) => (this.battle?.id === id ? this.battle : undefined) };
  onIdle: () => void = () => {};
  async idle(ms: number) {
    this.now += ms;
    this.onIdle();
    await new Promise((resolve) => setImmediate(resolve));
  }
  async joinAsSpectator(_battle: number, password?: string) {
    this.sent.push(password ? `join ${password}` : "join");
    return "secret";
  }
  askToWatch() {
    this.sent.push("watch");
  }
  leave() {
    this.sent.push("leave");
  }
  closed() {
    return false;
  }
}

const started: Controller[] = [];
afterEach(() => {
  for (const controller of started.splice(0)) controller.stop();
});

// The lobby's side of a game of ours: running once started.
function fakeGame(lobby: FakeLobby) {
  const game = { strangers: 0 };
  const hooks: GameHooks = {
    start: async () => {
      lobby.sent.push("start");
      lobby.battle = { ...BATTLE, ...lobby.battle, running: true };
    },
    strangers: () => game.strangers,
    stop: async () => {
      lobby.sent.push("stop");
      lobby.battle = { ...BATTLE, ...lobby.battle, running: false };
    },
  };
  return { game, hooks };
}

// The lobby's side of a join as a player: the room is BATTLE, not running until the test starts it.
function fakeJoin(lobby: FakeLobby): JoinHooks {
  const room = { ready: false, player: true };
  return {
    join: async (battle, password, options) => {
      const as = options?.spectator ? "spectator" : "player";
      room.player = as === "player";
      lobby.sent.push(`join-${as} ${battle.id} ${password ?? "-"}`);
      return "secret";
    },
    room: () => ({ players: 1, ready: room.ready, player: room.player, team: 0 }),
    setReady: (ready) => {
      room.ready = ready;
      lobby.sent.push(ready ? "ready" : "not-ready");
    },
    start: () => lobby.sent.push("start"),
    openRoom: async ({ public: open }) => {
      lobby.sent.push(open ? "public-room" : "privatehost");
      lobby.battle = { ...BATTLE, id: 9, running: false, passworded: !open };
      return open ? { battle: lobby.battle } : { battle: lobby.battle, password: "pw" };
    },
    claim: async ({ public: open }) => {
      lobby.sent.push(open ? "claim preset custom" : "claim");
      return lobby.boss;
    },
    admin: (request) => {
      if (request.kind === "remove-ai") throw new Error("no AI named x in the room");
      lobby.sent.push(request.kind);
    },
  };
}

const ROOM = { ...BATTLE, running: false, users: ["Host"] };

function setup() {
  const lobby = new FakeLobby();
  const { game, hooks: gameHooks } = fakeGame(lobby);
  const events: string[] = [];
  const routes: string[] = [];
  const state = { connections: 0, released: 0, routeIds: 0, prepared: [] as string[] };
  const hooks: Hooks = {
    user: "me",
    filter: { engineVersions: ["2026.09.03"] },
    prepare: async (battle) => {
      events.push("prepare");
      state.prepared.push(battle.mapName);
    },
    takeLock: async () => ({
      release: async () => {
        state.released++;
      },
    }),
    newRouteId: () => `r${++state.routeIds}`,
    openRoute: (id, route) => routes.push(`${id} ${route.host}:${route.port}`),
    closeRoute: (id) => routes.push(`closed ${id}`),
    connections: () => state.connections,
    addSecret: () => {},
    event: (kind) => events.push(kind),
    now: () => lobby.now,
    launchDelayMs: 100,
    connectTimeoutMs: 5_000,
    graceMs: 3_000,
    game: gameHooks,
    join: fakeJoin(lobby),
  };
  const controller = new Controller(lobby, hooks);
  started.push(controller);
  const running = controller.run();
  return { lobby, controller, events, routes, state, running, game };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 1000 && !done(); i++) await new Promise((r) => setImmediate(r));
  assert.ok(done(), "condition not reached");
}

test("a spectate joins, opens the route, and leaves when the page asks", async () => {
  const { lobby, controller, routes, state, running } = setup();
  controller.request(7);
  await until(() => controller.state().phase === "ready");
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  assert.equal(controller.state().route, "r1");
  state.connections = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.deepEqual(lobby.sent, ["join", "watch", "leave"]);
  assert.equal(routes.at(-1), "closed r1");
  assert.equal(controller.state().route, undefined);
  assert.equal(state.released, 1);
  assert.equal(controller.state().ended, "leave-requested");
  controller.stop();
  await running;
});

test("it leaves when the page's connection stays gone", async () => {
  const { lobby, controller, state, running } = setup();
  state.connections = 1;
  controller.request(7);
  await until(() => controller.state().phase === "ready");
  const readyAt = lobby.now;
  await until(() => lobby.now >= readyAt + 2_000); // the watch has seen the page connected
  state.connections = 0;
  await until(() => controller.state().phase === "idle");
  assert.equal(controller.state().ended, "page-gone");
  controller.stop();
  await running;
});

test("it leaves when the page never connects", async () => {
  const { controller, running } = setup();
  controller.request(7);
  await until(() => controller.state().ended === "page-never-came");
  controller.stop();
  await running;
});

test("it leaves when the battle ends", async () => {
  const { lobby, controller, state, running } = setup();
  controller.request(7);
  await until(() => controller.state().phase === "ready");
  state.connections = 1;
  lobby.battle = { ...BATTLE, running: false };
  await until(() => controller.state().ended === "battle-ended");
  controller.stop();
  await running;
});

test("a battle that cannot be joined is refused at once, and nothing is sent", () => {
  const { lobby, controller } = setup();
  lobby.battle = { ...BATTLE, locked: true };
  assert.throws(() => controller.request(7), /locked/);
  assert.throws(() => controller.request(8), /no such battle/);
  assert.deepEqual(lobby.sent, []);
  controller.stop();
});

test("a second request while one runs is refused", async () => {
  const { controller, running } = setup();
  controller.request(7);
  assert.throws(() => controller.request(7), /being spectated/);
  controller.stop();
  await running;
});

test("a failing prepare is reported, with nothing joined", async () => {
  const lobby = new FakeLobby();
  const controller = new Controller(lobby, {
    user: "me",
    filter: { engineVersions: ["2026.09.03"] },
    prepare: async () => {
      throw new Error("--prepare failed (exit 3); nothing joined");
    },
    takeLock: async () => undefined,
    newRouteId: () => "r",
    openRoute: () => {},
    closeRoute: () => {},
    connections: () => 0,
    addSecret: () => {},
    event: () => {},
    now: () => lobby.now,
    launchDelayMs: 0,
    connectTimeoutMs: 1,
    graceMs: 1,
  });
  started.push(controller);
  const running = controller.run();
  controller.request(7);
  await until(() => controller.state().phase === "failed");
  assert.match(controller.state().error ?? "", /nothing joined/);
  assert.deepEqual(lobby.sent, []);
  controller.stop();
  await running;
});

test("a join as a player waits in the room, sends the page's requests, and opens the route at the start", async () => {
  const { lobby, controller, routes, state, running } = setup();
  lobby.battle = ROOM;
  controller.requestJoin(7, undefined);
  await until(() => controller.state().phase === "room");
  assert.deepEqual(routes, []);
  controller.setReady(true);
  controller.requestStart();
  await until(() => lobby.sent.includes("start"));
  assert.deepEqual(lobby.sent, ["join-player 7 -", "ready", "start"]);
  lobby.battle = { ...ROOM, running: true };
  await until(() => controller.state().phase === "ready");
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  assert.equal(controller.state().room?.ready, true);
  state.connections = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.equal(lobby.sent.at(-1), "leave");
  assert.equal(routes.at(-1), "closed r1");
  controller.stop();
  await running;
});

test("a room is joined as a spectator when asked", async () => {
  const { lobby, controller, running } = setup();
  lobby.battle = ROOM;
  controller.requestJoin(7, undefined, true);
  assert.equal(controller.state().spectator, true); // told from the start, before the room says it
  await until(() => controller.state().phase === "room");
  assert.deepEqual(lobby.sent, ["join-spectator 7 -"]);
  controller.leave();
  await until(() => controller.state().phase === "idle");
  controller.stop();
  await running;
});

test("a running game's room is joined as a spectator, and only watch takes us into the game", async () => {
  const { lobby, controller, routes, state, events, running } = setup();
  controller.requestJoin(7, undefined, true);
  await until(() => controller.state().phase === "room");
  await lobby.idle(1_000); // the room's loop goes round: still in the room, nothing opened
  assert.equal(controller.state().phase, "room");
  assert.equal(controller.state().watchable, true);
  assert.deepEqual(routes, []);
  controller.requestInRoom({ kind: "watch" });
  await until(() => controller.state().phase === "ready");
  assert.deepEqual(lobby.sent, ["join-spectator 7 -", "watch"]);
  assert.ok(events.includes("asked-to-watch"));
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  assert.equal(controller.state().watchable, undefined);
  state.connections = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.equal(state.released, 1);
  controller.stop();
  await running;
});

test("in a running game's room, a game that ends leaves us in the room for the next one", async () => {
  const { lobby, controller, routes, running } = setup();
  controller.requestJoin(7, undefined, true);
  await until(() => controller.state().phase === "room");
  lobby.battle = ROOM;
  await until(() => controller.state().watchable === false);
  controller.requestInRoom({ kind: "watch" }); // no game to watch: nothing happens
  lobby.battle = BATTLE;
  await until(() => controller.state().phase === "ready");
  assert.deepEqual(lobby.sent, ["join-spectator 7 -"]); // a game we were in the room for
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  controller.stop();
  await running;
});

// In ROOM as a player, its game started by the room and watched by our page.
async function inRoomsGame() {
  const setupped = setup();
  const { lobby, controller, state } = setupped;
  lobby.battle = ROOM;
  controller.requestJoin(7, undefined);
  await until(() => controller.state().phase === "room");
  lobby.battle = { ...ROOM, running: true };
  await until(() => controller.state().phase === "ready");
  state.connections = 1;
  return setupped;
}

test("once its game is over we are back in the room, ready for its next game", async () => {
  const { lobby, controller, routes, state, events, running } = await inRoomsGame();
  lobby.battle = ROOM; // the game is over, the room stays
  await until(() => controller.state().phase === "room");
  assert.deepEqual(routes, ["r1 1.2.3.4:8452", "closed r1"]);
  assert.equal(state.released, 1);
  assert.ok(events.includes("back-in-room"));
  assert.ok(!lobby.sent.includes("leave"));
  lobby.battle = { ...ROOM, running: true }; // the next game
  await until(() => controller.state().phase === "ready");
  assert.equal(routes.at(-1), "r2 1.2.3.4:8452");
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.equal(lobby.sent.at(-1), "leave");
  controller.stop();
  await running;
});

test("leaving only the game keeps us in its room, which takes us back into the game", async () => {
  const { lobby, controller, routes, running } = await inRoomsGame();
  controller.leaveGame();
  await until(() => controller.state().phase === "room");
  await lobby.idle(1_000); // the room's loop goes round: the running game does not take us in
  assert.equal(controller.state().rejoinable, true);
  assert.deepEqual(lobby.sent, ["join-player 7 -"]);
  assert.deepEqual(routes, ["r1 1.2.3.4:8452", "closed r1"]);
  controller.requestInRoom({ kind: "watch" });
  await until(() => controller.state().phase === "ready");
  assert.deepEqual(lobby.sent, ["join-player 7 -"]); // the game server knows us as a player
  assert.equal(controller.state().rejoinable, undefined);
  controller.stop();
  await running;
});

test("a game left goes on to its end, and the room's next one takes us in", async () => {
  const { lobby, controller, running } = await inRoomsGame();
  controller.leaveGame();
  await until(() => controller.state().rejoinable === true);
  lobby.battle = ROOM;
  await until(() => controller.state().rejoinable === false);
  lobby.battle = { ...ROOM, running: true };
  await until(() => controller.state().phase === "ready");
  controller.stop();
  await running;
});

test("a spectator who leaves the game may watch it again from the room", async () => {
  const { controller, state, running } = setup();
  controller.requestJoin(7, undefined, true);
  await until(() => controller.state().phase === "room");
  controller.requestInRoom({ kind: "watch" });
  await until(() => controller.state().phase === "ready");
  state.connections = 1;
  controller.leaveGame();
  await until(() => controller.state().phase === "room");
  assert.equal(controller.state().watchable, true);
  controller.stop();
  await running;
});

test("a battle watched from the list has no room to stay in", async () => {
  const { lobby, controller, running } = setup();
  controller.request(7);
  await until(() => controller.state().phase === "ready");
  controller.leaveGame();
  await until(() => controller.state().phase === "idle");
  assert.equal(lobby.sent.at(-1), "leave");
  controller.stop();
  await running;
});

test("a room that closes with its game leaves us idle", async () => {
  const { lobby, controller, running } = await inRoomsGame();
  lobby.battle = undefined;
  await until(() => controller.state().phase === "idle");
  assert.equal(controller.state().ended, "battle-ended");
  controller.stop();
  await running;
});

test("leaving the room before the start leaves it, with no route opened", async () => {
  const { lobby, controller, routes, running } = setup();
  lobby.battle = ROOM;
  controller.requestJoin(7, undefined);
  await until(() => controller.state().phase === "room");
  controller.leave();
  await until(() => controller.state().ended === "leave-requested");
  assert.deepEqual(lobby.sent, ["join-player 7 -", "leave"]);
  assert.deepEqual(routes, []);
  controller.stop();
  await running;
});

test("a running battle, a locked room or a room without its password is not joined as a player", () => {
  const { lobby, controller } = setup();
  assert.throws(() => controller.requestJoin(7, undefined), /running/);
  lobby.battle = { ...ROOM, locked: true };
  assert.throws(() => controller.requestJoin(7, undefined), /locked/);
  lobby.battle = { ...ROOM, passworded: true };
  assert.throws(() => controller.requestJoin(7, undefined), /password/);
  assert.throws(() => controller.setReady(true), /not in a room/);
  assert.deepEqual(lobby.sent, []);
  controller.stop();
});

test("a spectator may join a running game's room, not a locked one", () => {
  const { lobby, controller } = setup();
  lobby.battle = { ...BATTLE, locked: true };
  assert.throws(() => controller.requestJoin(7, undefined, true), /as a spectator: locked/);
  lobby.battle = BATTLE;
  controller.requestJoin(7, undefined, true);
  controller.stop();
});

// A room of ours, opened and joined as its owner (`open`: a public room).
async function ownRoom(open = false) {
  const setUp = setup();
  setUp.controller.requestCreate({ public: open });
  await until(() => setUp.controller.state().phase === "room");
  return setUp;
}

test("our room is opened, joined with its password and claimed, and we own it", async () => {
  const { lobby, controller, routes, running } = await ownRoom();
  assert.deepEqual(lobby.sent, ["privatehost", "join-player 9 pw", "claim"]);
  assert.equal(controller.state().owner, true);
  assert.deepEqual(controller.state().ownRoom, { battle: 9, password: "pw" });
  assert.equal(controller.state().battle?.id, 9); // what a reloaded page goes back to
  assert.deepEqual(routes, []);
  controller.stop();
  await running;
});

test("our public room is an empty listed one, joined with no password and claimed as custom", async () => {
  const { lobby, controller, running } = await ownRoom(true);
  assert.deepEqual(lobby.sent, ["public-room", "join-player 9 -", "claim preset custom"]);
  assert.equal(controller.state().owner, true);
  assert.deepEqual(controller.state().ownRoom, { battle: 9 });
  controller.stop();
  await running;
});

test("the owner's changes are sent from the room's loop; what is wrong shows in the state", async () => {
  const { lobby, controller, running } = await ownRoom();
  controller.requestInRoom({ kind: "add-ai", ai: "SimpleAI", ally: 1 });
  controller.requestInRoom({ kind: "map", map: "Map" });
  await until(() => lobby.sent.includes("map"));
  assert.deepEqual(lobby.sent.slice(3), ["add-ai", "map"]);
  controller.requestInRoom({ kind: "remove-ai", name: "x" });
  await until(() => controller.state().roomError !== undefined);
  assert.match(controller.state().roomError ?? "", /no AI/);
  controller.stop();
  await running;
});

test("our room's start opens the route, readies, and starts only once the page's engine connects", async () => {
  const { lobby, controller, routes, state, running } = await ownRoom();
  controller.requestStart();
  await until(() => controller.state().phase === "armed");
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  assert.deepEqual(lobby.sent.slice(3), ["ready"]);
  state.connections = 1;
  await until(() => controller.state().phase === "playing");
  assert.deepEqual(lobby.sent.slice(3), ["ready", "start"]);
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.deepEqual(lobby.sent.slice(3), ["ready", "start", "stop", "leave"]);
  assert.equal(routes.at(-1), "closed r1");
  assert.equal(state.released, 1);
  controller.stop();
  await running;
});

test("the map our room starts on is fetched before the start, a change after the join too", async () => {
  const { lobby, controller, state, running } = await ownRoom();
  assert.ok(lobby.battle);
  lobby.battle.mapName = "Hooked 1.1.1"; // the owner changed the map in the room
  controller.requestStart();
  await until(() => controller.state().phase === "armed");
  assert.equal(state.prepared.at(-1), "Hooked 1.1.1");
  controller.stop();
  await running;
});

test("leaving our game against an AI stops it and keeps the room, which starts again", async () => {
  const { lobby, controller, state, running } = await ownRoom();
  controller.requestStart();
  state.connections = 1;
  await until(() => controller.state().phase === "playing");
  controller.leaveGame();
  await until(() => controller.state().phase === "room");
  assert.equal(controller.state().rejoinable, true); // for a while
  assert.deepEqual(lobby.sent.slice(3), ["ready", "start"]);
  await until(() => controller.state().rejoinable === false);
  assert.deepEqual(lobby.sent.slice(3), ["ready", "start", "stop"]);
  controller.requestStart();
  await until(() => controller.state().phase === "playing");
  controller.stop();
  await running;
});

test("leaving our game before it starts keeps the room", async () => {
  const { lobby, controller, running } = await ownRoom();
  controller.requestStart();
  await until(() => controller.state().phase === "armed");
  controller.leaveGame();
  await until(() => controller.state().phase === "room");
  assert.deepEqual(lobby.sent.slice(3), ["ready"]);
  controller.stop();
  await running;
});

test("a game of ours that friends play goes on when we leave", async () => {
  const { lobby, controller, state, running, game } = await ownRoom();
  controller.requestStart();
  state.connections = 1;
  await until(() => controller.state().phase === "playing");
  game.strangers = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.deepEqual(lobby.sent.slice(3), ["ready", "start", "leave"]);
  controller.stop();
  await running;
});

test("our room's game is not started when the page never connects", async () => {
  const { lobby, controller, running } = await ownRoom();
  controller.requestStart();
  await until(() => controller.state().ended === "page-never-came");
  assert.deepEqual(lobby.sent.slice(3), ["ready", "leave"]);
  controller.stop();
  await running;
});

test("only the owner changes a room; someone else's start is a vote as before", async () => {
  const { lobby, controller, running } = setup();
  lobby.battle = ROOM;
  controller.requestJoin(7, undefined);
  await until(() => controller.state().phase === "room");
  assert.equal(controller.state().owner, false);
  assert.throws(
    () => controller.requestInRoom({ kind: "add-ai", ai: "SimpleAI", ally: 1 }),
    /owner/,
  );
  controller.requestStart();
  await until(() => lobby.sent.includes("start"));
  assert.equal(controller.state().phase, "room");
  controller.stop();
  await running;
});

test("a room of ours is refused while a spectate runs", async () => {
  const { controller, running } = setup();
  controller.request(7);
  assert.throws(() => controller.requestCreate(), /under way/);
  controller.stop();
  await running;
});

test("a rejoin joins the running battle's room with its password, opens the route, and does not ask to watch", async () => {
  const { lobby, controller, routes, state, running } = setup();
  lobby.battle = { ...BATTLE, passworded: true, locked: true };
  controller.requestRejoin(7, { password: "pw", ours: false });
  await until(() => controller.state().phase === "ready");
  assert.equal(controller.state().kind, "rejoin");
  assert.deepEqual(routes, ["r1 1.2.3.4:8452"]);
  state.connections = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.deepEqual(lobby.sent, ["join pw", "leave"]);
  controller.stop();
  await running;
});

test("leaving a rejoined game leads to its room, and back into the game as its player", async () => {
  const { lobby, controller, running } = setup();
  controller.requestRejoin(7, { password: "pw", ours: false });
  await until(() => controller.state().phase === "ready");
  controller.leaveGame();
  await until(() => controller.state().phase === "room");
  assert.deepEqual(lobby.sent, ["join pw", "leave", "join-spectator 7 pw"]);
  controller.requestInRoom({ kind: "watch" });
  await until(() => controller.state().phase === "ready");
  assert.equal(controller.state().room?.player, true);
  controller.stop();
  await running;
});

test("a rejoined game of ours that nobody else plays is stopped in its room once we leave", async () => {
  const { lobby, controller, state, running } = setup();
  controller.requestRejoin(7, { ours: true });
  await until(() => controller.state().phase === "ready");
  state.connections = 1;
  controller.leave();
  await until(() => controller.state().phase === "idle");
  assert.deepEqual(lobby.sent, ["join", "stop", "leave"]);
  controller.stop();
  await running;
});

test("a battle no longer running, or gone, is not rejoined", () => {
  const { lobby, controller } = setup();
  lobby.battle = { ...BATTLE, running: false };
  assert.throws(() => controller.requestRejoin(7, { ours: false }), /not running/);
  assert.throws(() => controller.requestRejoin(8, { ours: false }), /no such battle/);
  assert.deepEqual(lobby.sent, []);
  controller.stop();
});

test("after a reload our room is joined again as its owner", async () => {
  const { lobby, controller, running } = setup();
  lobby.battle = { ...ROOM, passworded: true };
  controller.requestJoin(7, "pw", false, true);
  await until(() => controller.state().phase === "room");
  assert.equal(controller.state().owner, true);
  assert.equal(controller.ownRoomId(), 7);
  assert.deepEqual(lobby.sent, ["join-player 7 pw", "claim"]);
  controller.stop();
  await running;
});

test("a public room the autohost would not let us boss was someone's: it is left, and said", async () => {
  const { lobby, controller, running } = setup();
  lobby.boss = false;
  controller.requestCreate({ public: true });
  await until(() => controller.state().phase === "failed");
  assert.equal(controller.state().error, PUBLIC_TAKEN);
  assert.equal(lobby.sent.at(-1), "leave");
  controller.stop();
  await running;
});

test("our room the autohost would not let us boss says so, and is still ours", async () => {
  const { lobby, controller, running } = setup();
  lobby.boss = false;
  controller.requestCreate();
  await until(() => controller.state().phase === "room");
  assert.equal(controller.state().owner, true);
  assert.equal(controller.state().roomError, NOT_BOSS);
  controller.stop();
  await running;
});
