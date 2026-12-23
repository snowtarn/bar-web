import assert from "node:assert/strict";
import { test } from "node:test";
import { friendLobby, hostLobby } from "./link-lobby.mjs";
import { LIST_FULL, QuickMatch, START_MS } from "./quick-session.mjs";

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
};

// A clock that only `pass` moves, half a second at a time.
function fakeClock() {
  let now = 0;
  const timers = new Set();
  const add = (fn, ms, again) => {
    const timer = { fn, ms, at: now + ms, again };
    timers.add(timer);
    return timer;
  };
  const drop = (timer) => timers.delete(timer);
  const run = (timer) => {
    if (timer.again) timer.at += timer.ms;
    else drop(timer);
    timer.fn();
  };
  return {
    now: () => now,
    every: (fn, ms) => add(fn, ms, true),
    stopEvery: drop,
    later: (fn, ms) => add(fn, ms, false),
    stopLater: drop,
    async pass(ms) {
      for (const end = now + ms; now < end; ) {
        now += 500;
        for (const timer of [...timers]) if (timer.at <= now && timers.has(timer)) run(timer);
        await settle();
      }
    },
  };
}

// The site: its rooms' sockets and public list, as bar-infra rooms.mjs and room-list.mjs have
// them. `refuses`: ids of rooms no friend gets into. `site.full`: the list takes no new room.
function fakeSite(clock) {
  const rooms = new Map(); // id -> {host, friends: peer -> socket, listing, since}
  const refuses = new Set();
  const site = { rooms, refuses, full: false };
  const deliver = (socket, message) =>
    queueMicrotask(() => socket.open && socket.onmessage?.({ data: JSON.stringify(message) }));
  const closed = (socket) => {
    socket.open = false;
    queueMicrotask(() => socket.onclose?.());
  };
  function hostSocket(id) {
    const room = { friends: new Map(), listing: null, since: 0 };
    const send = (text) => {
      const { type, to, ...rest } = JSON.parse(text);
      if (type === "list") {
        const full = site.full && !room.listing;
        deliver(room.host, { type: "listing", full });
        if (full) return;
        room.since ||= clock.now() + rooms.size;
        room.listing = rest;
      } else if (type === "unlist") room.listing = null;
      else
        for (const [peer, friend] of room.friends)
          if (to === undefined || to === peer) deliver(friend, { type, ...rest });
    };
    room.host = { open: true, readyState: 1, send };
    room.host.close = () => {
      rooms.delete(id);
      for (const friend of room.friends.values()) closed(friend);
      closed(room.host);
    };
    rooms.set(id, room);
    return room.host;
  }
  function friendSocket(id, query) {
    const socket = { open: true, readyState: 1, send() {}, close: () => closed(socket) };
    const room = rooms.get(id);
    if (!room || refuses.has(id)) {
      closed(socket);
      return socket;
    }
    const peer = room.friends.size + 1;
    const name = new URLSearchParams(query).get("name");
    room.friends.set(peer, socket);
    socket.close = () => {
      if (!room.friends.delete(peer)) return;
      deliver(room.host, { type: "left", peer });
      closed(socket);
    };
    deliver(socket, { type: "welcome", peer, token: `t${peer}` });
    deliver(room.host, { type: "joined", peer, name });
    return socket;
  }
  const list = () =>
    [...rooms]
      .filter(([, room]) => room.listing)
      .map(([id, { listing, since }]) => ({ id, ...listing, since, ping: 20 }));
  return Object.assign(site, { list, hostSocket, friendSocket });
}

// A person on the page, with what the page did.
function person(world, name, { kind = "computer", map, checkStart = async () => null } = {}) {
  const { clock, site } = world;
  const did = { told: [], games: [], closedGames: 0 };
  let made = 0;
  const lobbyTimers = { every: () => 1, stopEvery() {} };
  const side = (at) => ({ ...at, name, otherName: () => `${name}_2`, ...lobbyTimers });
  const match = new QuickMatch({
    ...clock,
    kind,
    newId: () => `${name}-${++made}`,
    listRooms: async () => site.list(),
    host: (at) =>
      hostLobby({ ...side(at), ais: [], quick: kind, map, open: () => site.hostSocket(at.id) }),
    join: (at) => friendLobby({ ...side(at), open: (_, query) => site.friendSocket(at.id, query) }),
    openGame: (started, room) => did.games.push({ ...started, room: room.id, lobby: room.lobby }),
    closeGame: () => did.closedGames++,
    checkStart,
    tell: ({ result }) => did.told.push(result),
    onChange() {},
  });
  return { match, did, phase: () => match.view().phase };
}

function world() {
  const clock = fakeClock();
  return { clock, site: fakeSite(clock) };
}

const press = async (...people) => {
  for (const { match } of people) match.press();
  await settle();
};

test("a second person joins the first one's waiting room, and the game starts by itself", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy);
  assert.equal(amy.phase(), "looking");
  assert.equal(w.site.list()[0].mode, "quick");
  await press(bo);
  assert.equal(amy.match.view().other, "bo");
  assert.equal(bo.match.view().other, "amy");
  assert.equal(bo.match.view().startsIn, START_MS / 1000);
  await w.clock.pass(START_MS);
  assert.deepEqual([amy.did.told, bo.did.told], [["met"], ["joined"]]);
  assert.equal(amy.did.games[0].setup.friends[0].name, "bo");
  assert.match(bo.did.games[0].script, /myplayername=bo;/);
});

test("two who press at the same moment end in one game", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy, bo);
  assert.equal(w.site.rooms.size, 2, "both opened a room");
  await w.clock.pass(5000 + START_MS);
  assert.deepEqual([amy.did.told, bo.did.told], [["met"], ["merged"]]);
  assert.deepEqual([...w.site.rooms.keys()], ["amy-1"]);
});

test("both play the map of the room that stays, whatever each had drawn", async () => {
  const w = world();
  const [amy, bo] = [
    person(w, "amy", { map: "Avalanche 3.4" }),
    person(w, "bo", { map: "Great Divide V1" }),
  ];
  await press(amy, bo);
  assert.deepEqual([amy.match.map, bo.match.map], ["Avalanche 3.4", "Great Divide V1"]);
  await w.clock.pass(5000 + START_MS);
  assert.equal(bo.match.map, "Avalanche 3.4");
  assert.equal(amy.did.games[0].setup.map.name, "Avalanche 3.4");
  assert.equal(bo.did.games[0].battle.map, "Avalanche 3.4");
});

test("a host the full list refused is told, and moves to a room that waits", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  w.site.full = true;
  await press(bo);
  assert.equal(bo.match.view().problem, LIST_FULL);
  assert.equal(bo.phase(), "looking");
  w.site.full = false;
  await press(amy);
  await w.clock.pass(5000 + START_MS);
  assert.deepEqual([amy.did.told, bo.did.told], [["met"], ["merged"]]);
  assert.equal(bo.match.view().problem, null);
});

test("a phone's room gives way to a computer's, however long it waited", async () => {
  const w = world();
  const phone = person(w, "phone", { kind: "phone" });
  const computer = person(w, "computer");
  await press(phone, computer);
  await w.clock.pass(5000 + START_MS);
  assert.deepEqual([phone.did.told, computer.did.told], [["merged"], ["met"]]);
});

test("a third person during the countdown is turned away and waits on", async () => {
  const w = world();
  const [amy, bo, cy] = [person(w, "amy"), person(w, "bo"), person(w, "cy")];
  await press(amy);
  await press(bo, cy);
  assert.equal(cy.phase(), "looking");
  assert.equal(cy.match.roomId, "cy-1");
  await w.clock.pass(START_MS);
  assert.deepEqual([amy.phase(), bo.phase(), cy.phase()], ["playing", "playing", "looking"]);
  assert.equal(amy.did.games[0].setup.friends.length, 1);
});

test("three at the same moment: two play, the third waits on", async () => {
  const w = world();
  const people = [person(w, "amy"), person(w, "bo"), person(w, "cy")];
  await press(...people);
  await w.clock.pass(20_000);
  const phases = people.map((p) => p.phase()).sort();
  assert.deepEqual(phases, ["looking", "playing", "playing"]);
});

test("a room that takes nobody is asked once, then we wait in our own", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy);
  w.site.refuses.add("amy-1");
  await press(bo);
  await w.clock.pass(10_000);
  assert.equal(bo.phase(), "looking");
  assert.equal(bo.match.roomId, "bo-1");
});

test("the other one leaving in the countdown sends us back to waiting", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy);
  await press(bo);
  bo.match.cancel();
  await settle();
  assert.equal(amy.phase(), "looking");
  assert.equal(w.site.list()[0].players, 1);
  await w.clock.pass(START_MS);
  assert.equal(amy.did.games.length, 0);
  assert.deepEqual([amy.did.told, bo.did.told], [[], ["cancelled"]]);
});

test("the host leaving in the countdown sends the other to a room of its own", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy);
  await press(bo);
  amy.match.cancel();
  await settle();
  assert.equal(bo.phase(), "looking");
  assert.deepEqual([...w.site.rooms.keys()], ["bo-1"]);
});

test("after a minute alone a skirmish is suggested, and following it leaves the room", async () => {
  const w = world();
  const amy = person(w, "amy");
  await press(amy);
  await w.clock.pass(59_000);
  assert.equal(amy.match.view().suggest, false);
  await w.clock.pass(1000);
  assert.equal(amy.match.view().suggest, true);
  amy.match.cancel("skirmish");
  assert.deepEqual(amy.did.told, ["skirmish"]);
  assert.equal(w.site.rooms.size, 0);
  assert.equal(amy.match.view().suggest, false);
});

test("a page of an old release says so and looks for nobody", async () => {
  const w = world();
  const amy = person(w, "amy", { checkStart: async () => "Reload first." });
  await press(amy);
  assert.equal(amy.match.view().problem, "Reload first.");
  assert.equal(amy.phase(), "idle");
  assert.deepEqual(amy.did.told, ["failed"]);
});

test("a page that waited across a deploy joins no newer page's room and says so", async () => {
  const w = world();
  let refusal = null;
  const old = person(w, "old", { kind: "phone", checkStart: async () => refusal });
  await press(old);
  refusal = "Reload first.";
  const newer = person(w, "newer");
  w.site.refuses.add("old-1"); // so that both wait
  await press(newer);
  await w.clock.pass(5000);
  assert.equal(old.match.view().problem, "Reload first.");
  assert.deepEqual(old.did.told, ["failed"]);
  assert.deepEqual([...w.site.rooms.keys()], [newer.match.roomId]);
  assert.equal(newer.phase(), "looking");
});

test("after the game both can press again; the host's room stays until it does", async () => {
  const w = world();
  const [amy, bo] = [person(w, "amy"), person(w, "bo")];
  await press(amy);
  await press(bo);
  await w.clock.pass(START_MS);
  amy.match.back();
  await settle();
  assert.equal(bo.phase(), "playing");
  assert.equal(w.site.list().length, 0);
  bo.match.back();
  assert.equal(bo.phase(), "idle");
  await press(amy);
  assert.equal(amy.match.roomId, "amy-2");
  assert.deepEqual([...w.site.rooms.keys()], ["amy-2"]);
});

// The host's own page tells its lobby of both, while the game's page stays on the screen.
for (const end of ["gameOver", "ended"])
  test(`the host's room leaves the list at the game's end, not at the way back: ${end}`, async () => {
    const w = world();
    const [amy, bo] = [person(w, "amy"), person(w, "bo")];
    await press(amy, bo);
    await w.clock.pass(5000 + START_MS);
    assert.equal(w.site.list()[0].playing, true);
    amy.did.games[0].lobby[end]();
    bo.match.back();
    await settle();
    assert.equal(amy.phase(), "playing");
    assert.deepEqual(w.site.list(), []);
  });

test("a cancel while the list is asked ends it there", async () => {
  const w = world();
  const amy = person(w, "amy");
  amy.match.press();
  amy.match.cancel();
  await settle();
  assert.equal(amy.phase(), "idle");
  assert.equal(w.site.rooms.size, 0);
});
