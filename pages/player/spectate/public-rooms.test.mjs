import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchRooms, LIST_PATH, mountPublicRooms, roomFacts, syncRows } from "./public-rooms.mjs";

const HERE = "https://site.example/room/";
const ROOM = {
  id: "abcdefghijklmnopqrst",
  host: "amy",
  map: "Hooked 1.1.1",
  players: 2,
  playing: false,
  continent: "EU",
  ping: 20,
};

const answering =
  (body, ok = true) =>
  async (url) => ({
    ok,
    url: String(url),
    json: async () => body,
  });

test("a room's facts: map, people, a game on, continent and the round trip", () => {
  assert.equal(roomFacts(ROOM), "Hooked · 2 people · Europe · ping about 20 ms");
  const far = { ...ROOM, players: 1, playing: true, continent: null, ping: null };
  assert.equal(roomFacts(far), "Hooked · 1 person · in a game");
  assert.match(roomFacts({ ...ROOM, map: "Some New Map 2" }), /^Some New Map 2 · /);
});

test("the rooms come from the site's list, and none when it has none", async () => {
  const asked = [];
  const fetcher = async (url) => (asked.push(String(url)), answering({ rooms: [ROOM] })());
  assert.deepEqual(await fetchRooms(HERE, fetcher), [ROOM]);
  assert.deepEqual(asked, [`https://site.example${LIST_PATH}`]);
  assert.deepEqual(await fetchRooms(HERE, answering({}, false)), []);
  assert.deepEqual(await fetchRooms(HERE, answering({ rooms: "x" })), []);
  assert.deepEqual(await fetchRooms(HERE, () => Promise.reject(new Error("offline"))), []);
});

// A page's elements as the list uses them.
class Element {
  constructor(tag) {
    Object.assign(this, { tag, children: [], hidden: false, textContent: "" });
  }
  append(...children) {
    this.children.push(...children);
  }
  replaceChildren(...children) {
    this.children = children;
  }
}

function section() {
  const doc = { visibilityState: "visible", createElement: (tag) => new Element(tag) };
  const list = new Element("ul");
  const none = new Element("p");
  return {
    ownerDocument: doc,
    hidden: true,
    list,
    none,
    querySelector: (selector) => (selector === "ul" ? list : none),
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const noTimer = { every: () => 1, stopEvery: () => {} };

test("the list shows the other rooms with a link to join, not our own", async () => {
  const s = section();
  const other = { ...ROOM, id: "bcdefghijklmnopqrstu", host: "bob", playing: true };
  const fetcher = answering({ rooms: [ROOM, other] });
  mountPublicRooms(s, { here: HERE, own: ROOM.id, fetcher, ...noTimer });
  await flush();
  assert.equal(s.hidden, false);
  assert.equal(s.list.children.length, 1);
  const [title, facts, ...join] = s.list.children[0].children;
  assert.equal(title.textContent, "bob's room");
  assert.match(facts.textContent, /in a game/);
  assert.deepEqual(join, [], "a room in a game has no Join");
  assert.equal(s.none.hidden, true);
});

test("a room to join links to it; none at all says so", async () => {
  const s = section();
  mountPublicRooms(s, { here: HERE, fetcher: answering({ rooms: [ROOM] }), ...noTimer });
  await flush();
  const join = s.list.children[0].children[2];
  assert.equal(join.textContent, "Join");
  assert.match(join.href, /abcdefghijklmnopqrst/);
  const empty = section();
  mountPublicRooms(empty, { here: HERE, fetcher: answering({ rooms: [] }), ...noTimer });
  await flush();
  assert.equal(empty.none.hidden, false);
});

// A list's rows as syncRows keeps them: each row an Element named by its room's host.
const rowOf = (room) => Object.assign(new Element("li"), { textContent: room.host });
const BOB = { ...ROOM, id: "bcdefghijklmnopqrstu", host: "bob" };

test("a refresh keeps the rows of unchanged rooms and makes changed ones again", () => {
  const list = new Element("ul");
  syncRows(list, [ROOM, BOB], rowOf);
  const [amy, bob] = list.children;
  syncRows(list, [ROOM, { ...BOB, players: 3 }], rowOf);
  assert.equal(list.children[0], amy);
  assert.notEqual(list.children[1], bob);
  assert.match(list.children[1].roomKey, /3 people/);
});

test("the rows are not touched when nothing changed", () => {
  const list = new Element("ul");
  syncRows(list, [ROOM, BOB], rowOf);
  let replaced = 0;
  list.replaceChildren = () => replaced++;
  syncRows(list, [ROOM, BOB], rowOf);
  assert.equal(replaced, 0);
});

test("a room that came after the first answer is marked new, the first ones not", () => {
  const list = new Element("ul");
  const seen = syncRows(list, [ROOM], rowOf, null);
  syncRows(list, [ROOM, BOB], rowOf, seen);
  assert.deepEqual(
    list.children.map((row) => row.className ?? ""),
    ["", "new"],
  );
});
