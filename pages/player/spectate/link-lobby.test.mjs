import assert from "node:assert/strict";
import { test } from "node:test";
import {
  friendLobby,
  HOST_GONE,
  heldSender,
  hostLobby,
  LISTING_MS,
  NOT_OPEN,
  newRoomAddress,
  newRoomId,
  newSecret,
  roomIdOf,
  roomLink,
  roomSocketUrl,
  roomsOffered,
  roomToOpen,
} from "./link-lobby.mjs";

// The room's Durable Object as the two sides see it (bar-infra rooms.mjs): the host's text to one
// friend ({to}) or all, a friend's to the host with `from`; joins and leaves told to the host.
function fakeRoom() {
  const friends = new Map(); // peer -> socket
  const taken = new Set(); // friends' names
  let host = null;
  const listings = []; // the host's messages for the public list, not the friends'
  const deliver = (socket, data) => socket.onmessage?.({ data });
  const socketOf = (kind, query) => {
    const socket = { sent: [], closed: false };
    socket.close = () => {
      socket.closed = true;
      queueMicrotask(() => socket.onclose?.()); // as a browser's socket tells its own close
    };
    if (kind === "host") {
      host = socket;
      socket.send = (text) => {
        const message = JSON.parse(text);
        if (message.type === "list" || message.type === "unlist") return listings.push(message);
        const to = Number.isInteger(message.to) ? [friends.get(message.to)] : [...friends.values()];
        for (const friend of to) deliver(friend, text);
      };
      return socket;
    }
    const name = new URLSearchParams(query).get("name");
    if (taken.has(name)) {
      queueMicrotask(() => socket.onclose?.()); // the room refuses a name it has (409)
      return socket;
    }
    taken.add(name);
    const peer = friends.size + 1;
    friends.set(peer, socket);
    socket.send = (text) => deliver(host, JSON.stringify({ ...JSON.parse(text), from: peer }));
    queueMicrotask(() => {
      deliver(socket, JSON.stringify({ type: "welcome", peer, token: `t${peer}` }));
      deliver(host, JSON.stringify({ type: "joined", peer, name }));
    });
    return socket;
  };
  // the host's connection gone: the room closes every friend's
  const hostGone = () => {
    for (const friend of friends.values()) friend.onclose?.();
  };
  return { open: socketOf, listings, hostGone };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

// A room of "host" with "amy" joined; what each side's game was handed. `hostNames` and
// `amyNames`: each side's check of a name with the site (none: every name taken).
async function room({ hostNames, amyNames } = {}) {
  const fake = fakeRoom();
  const started = {};
  const host = hostLobby({
    open: fake.open,
    id: "r1",
    name: "host",
    ais: ["simpleai"],
    onStart: (game) => (started.host = game),
    ...(hostNames && { checkName: hostNames }),
  });
  const amy = friendLobby({
    open: fake.open,
    id: "r1",
    name: "amy",
    onStart: (game) => (started.amy = game),
    ...(amyNames && { checkName: amyNames }),
  });
  await tick();
  return { host, amy, started };
}

test("a friend's join reaches the host's room, and the room reaches the friend", async () => {
  const { host, amy } = await room();
  assert.deepEqual(
    host.room().members.map((m) => m.name),
    ["host", "amy"],
  );
  assert.equal(host.room().owner, true);
  assert.equal(amy.room().owner, false);
  assert.equal(amy.room().me, "amy");
  await amy.say("hello");
  assert.deepEqual(amy.room().lines.at(-1), { n: 2, user: "amy", text: "hello", ex: false });
});

test("the owner's changes reach the friend; a wrong one is refused and shown", async () => {
  const { host, amy } = await room();
  await host.change({ kind: "add-ai", ai: "simpleai", ally: 1 });
  assert.ok(amy.room().members.some((m) => m.name === "SimpleAI1"));
  await assert.rejects(host.change({ kind: "add-ai", ai: "KAIK", ally: 1 }), /no AI KAIK/);
  assert.match(host.room().error, /no AI KAIK/);
  await assert.rejects(amy.change({ kind: "map", map: "x" }), /Only the room host/);
});

test("the start hands the host its setup and each friend its script and token", async () => {
  const { host, amy, started } = await room();
  await host.start();
  assert.deepEqual(
    started.host.setup.friends.map((f) => f.name),
    ["amy"],
  );
  assert.equal(started.amy.token, "t1");
  assert.match(started.amy.script, /myplayername=amy;/);
  assert.equal(started.amy.battle.map, host.room().map);
  assert.equal(amy.room().running, true);
});

test("during the game each one's load reaches the whole room", async () => {
  const { host, amy } = await room();
  await host.start();
  await amy.setLoading(40);
  await host.setLoading(100);
  await tick();
  const loads = (lobby) => lobby.room().members.map((m) => [m.name, m.loading]);
  assert.deepEqual(loads(host), [
    ["host", 100],
    ["amy", 40],
  ]);
  assert.deepEqual(loads(amy), loads(host));
});

test("a room's id, link and socket addresses", () => {
  const id = newRoomId((bytes) => bytes.fill(33));
  assert.equal(id, "b".repeat(20));
  assert.equal(
    newSecret((bytes) => bytes.fill(0)),
    "a".repeat(12),
  );
  assert.equal(
    roomSocketUrl("https://site.example/online?x=1", id, "game", "?token=t"),
    `wss://site.example/rooms/${id}/game?token=t`,
  );
  assert.equal(
    roomSocketUrl("http://127.0.0.1:8080/online", id, "host"),
    `ws://127.0.0.1:8080/rooms/${id}/host`,
  );
  assert.equal(
    roomLink("https://site.example/online?x=1#y", id),
    `https://site.example/online?room=${id}`,
  );
});

test("rooms are offered where the site's rooms path asks for a WebSocket", async () => {
  const answering = (status) => async () => ({ status });
  assert.equal(await roomsOffered("https://site.example/online", answering(426)), true);
  assert.equal(await roomsOffered("https://site.example/online", answering(404)), false);
  const failing = async () => {
    throw new Error("offline");
  };
  assert.equal(await roomsOffered("https://site.example/online", failing), false);
});

test("a room's link is the site's room address, the same for host and friends; its id read back", () => {
  const id = "abcdefghijklmnopqrst";
  const link = roomLink("https://site.example/multiplayer?x=1", id, "/room");
  assert.equal(link, `https://site.example/room/${id}`);
  assert.equal(roomIdOf(link, "/room"), id);
  assert.equal(
    roomIdOf(`https://site.example/multiplayer?room=${id}`),
    id,
    "the repository's pages",
  );
  assert.equal(roomIdOf("https://site.example/room/NOT-AN-ID", "/room"), null);
  assert.equal(roomIdOf("https://site.example/multiplayer", "/room"), null);
});

test("the room page opens the room its address names, or hosts a new one at once", () => {
  const id = "a".repeat(20);
  const at = `https://site.example/room/${id}`;
  assert.deepEqual(roomToOpen(at, "/room", null), { id, hosting: false });
  assert.deepEqual(roomToOpen(at, "/room", id), { id, hosting: true }); // the host's reload
  const fresh = roomToOpen("https://site.example/room", "/room", id, () => "b".repeat(20));
  assert.deepEqual(fresh, { id: "b".repeat(20), hosting: true });
});

test("a link cut short opens no room; the room page's own address makes one", () => {
  const cut = roomToOpen("https://site.example/room/zzzzzzzz", "/room", null);
  assert.deepEqual(cut, { id: null, hosting: false });
  const bare = roomToOpen("https://site.example/room/", "/room", null, () => "b".repeat(20));
  assert.deepEqual(bare, { id: "b".repeat(20), hosting: true });
});

test("a new room is made at the room page's own address", () => {
  const id = "a".repeat(20);
  assert.equal(
    newRoomAddress(`https://site.example/room/${id}?x=1`, "/room"),
    "https://site.example/room",
  );
  assert.equal(
    newRoomAddress(`https://site.example/room.html?x=1&room=${id}`),
    "https://site.example/room.html?x=1",
  );
});

const names = (lobby) => lobby.room().members.map((m) => m.name);

test("the host renames itself, and its room is called after the new name", async () => {
  const { host, amy } = await room();
  await host.rename("Boss");
  await tick();
  assert.deepEqual(names(host), ["Boss", "amy"]);
  assert.equal(host.room().me, "Boss");
  assert.equal(amy.room().title, "Boss's room");
});

test("a friend asks the host for a new name, and the room's answer names it", async () => {
  const { host, amy } = await room();
  await amy.rename("Amelia");
  await tick();
  assert.deepEqual(names(host), ["host", "Amelia"]);
  assert.equal(amy.room().me, "Amelia");
});

test("a name already in the room is refused", async () => {
  const { host, amy } = await room();
  await assert.rejects(host.rename("amy"), /someone else's/);
  await amy.rename("host");
  await tick();
  assert.deepEqual(names(host), ["host", "amy"]);
  assert.equal(amy.room().me, "amy");
});

// The site's words: "Bad" is refused.
const siteNames = async (name) => (name === "Bad" ? "Pick another name" : null);

test("a name the site refuses is refused to the host and to a friend", async () => {
  const { host, amy } = await room({ hostNames: siteNames, amyNames: siteNames });
  await assert.rejects(host.rename("Bad"), /Pick another name/);
  await assert.rejects(amy.rename("Bad"), /Pick another name/);
  assert.deepEqual(names(host), ["host", "amy"]);
});

test("the host checks a friend's new name itself, whatever the friend's page did", async () => {
  const { host, amy } = await room({ hostNames: siteNames });
  await amy.rename("Bad");
  await tick();
  assert.deepEqual(names(host), ["host", "amy"]);
  await amy.rename("Amelia");
  await tick();
  assert.deepEqual(names(host), ["host", "Amelia"]);
});

test("a friend whose name the room has joins once more by another name", async () => {
  const fake = fakeRoom();
  hostLobby({ open: fake.open, id: "r1", name: "host", ais: [], onStart: () => {} });
  friendLobby({ open: fake.open, id: "r1", name: "amy", onStart: () => {} });
  const closed = [];
  const second = friendLobby({
    open: fake.open,
    id: "r1",
    name: "amy",
    onStart: () => {},
    onClosed: (reason) => closed.push(reason),
    otherName: () => "Player 1234",
  });
  await tick();
  await tick();
  assert.deepEqual(closed, []);
  assert.equal(second.room().me, "Player 1234");
});

test("a listed room tells the public list of each change and on a timer, until unlisted", async () => {
  const fake = fakeRoom();
  const timers = [];
  const host = hostLobby({
    open: fake.open,
    id: "r1",
    name: "host",
    ais: [],
    onStart: () => {},
    every: (run, ms) => timers.push({ run, ms }) && timers.length,
    stopEvery: (n) => (timers[n - 1].stopped = true),
  });
  assert.equal(host.listed(), false);
  host.setListed(true);
  const map = host.room().map;
  assert.deepEqual(fake.listings, [
    { type: "list", host: "host", map, players: 1, playing: false },
  ]);
  friendLobby({ open: fake.open, id: "r1", name: "amy", onStart: () => {} });
  await tick();
  assert.equal(fake.listings.at(-1).players, 2);
  timers[0].run();
  assert.equal(fake.listings.length, 3);
  assert.equal(timers[0].ms, LISTING_MS);
  host.setListed(false);
  assert.deepEqual(fake.listings.at(-1), { type: "unlist" });
  assert.ok(timers[0].stopped);
  await host.say("hi");
  assert.equal(fake.listings.length, 4, "an unlisted room tells the list nothing");
});

test("what the host sends while its socket still connects is sent when it opens, in order", () => {
  const sent = [];
  const listeners = {};
  const socket = {
    readyState: 0,
    send: (text) => sent.push(JSON.parse(text).n),
    addEventListener: (type, listener) => (listeners[type] = listener),
  };
  const send = heldSender(socket);
  send({ n: 1 });
  send({ n: 2 });
  assert.deepEqual(sent, []);
  socket.readyState = 1;
  listeners.open();
  send({ n: 3 });
  assert.deepEqual(sent, [1, 2, 3]);
});

test("the host's quick teams fill the room with AIs, on a map made for them", async () => {
  const host = hostLobby({
    open: fakeRoom().open,
    id: "r1",
    name: "host",
    ais: [],
    onStart: () => {},
  });
  await host.fill("2v2");
  const sides = host.room().members.map((m) => m.ally);
  assert.deepEqual(sides, [0, 0, 1, 1]);
  await host.fill("1v1");
  assert.equal(host.room().members.length, 2);
  assert.equal(host.state().members.length, 2);
});

// A host and amy in a room, each side's reasons for its room ending.
async function closingRoom() {
  const fake = fakeRoom();
  const closed = { host: [], amy: [] };
  const side = (who) => ({
    open: fake.open,
    id: "r1",
    name: who,
    onStart: () => {},
    onClosed: (r) => closed[who].push(r),
  });
  const host = hostLobby({ ...side("host"), ais: [] });
  const amy = friendLobby(side("amy"));
  await tick();
  return { fake, host, amy, closed };
}

test("leaving a room is not told as the room closing, for the host or a friend", async () => {
  const { host, amy, closed } = await closingRoom();
  await amy.leave();
  await host.leave();
  await tick();
  assert.deepEqual(closed, { host: [], amy: [] });
});

test("a friend whose host left is told so, once", async () => {
  const { fake, closed } = await closingRoom();
  fake.hostGone();
  await tick();
  assert.deepEqual(closed.amy, [HOST_GONE]);
});

test("a room that never lets a friend in, under either name, is told as not open", async () => {
  const closed = [];
  const refusing = () => {
    const socket = { sent: [], send: () => {}, close: () => {} };
    queueMicrotask(() => socket.onclose?.()); // the relay refuses a room without its host (404)
    return socket;
  };
  friendLobby({
    open: refusing,
    id: "gone",
    link: "https://bar.example/room/gone",
    name: "amy",
    onStart: () => {},
    onClosed: (why) => closed.push(why),
    otherName: () => "amy 2",
  });
  await tick();
  await tick();
  assert.deepEqual(closed, [NOT_OPEN]);
});
