import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchList,
  LIST_PATH,
  mountPublicRooms,
  offerOf,
  roomFacts,
  syncRows,
} from "./public-rooms.mjs";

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

test("a room's facts: map, people, continent and the round trip", () => {
  assert.equal(roomFacts(ROOM), "Hooked · 2 people · Europe · ping about 20 ms");
  const far = { ...ROOM, players: 1, continent: null, ping: null };
  assert.equal(roomFacts(far), "Hooked · 1 person");
  assert.match(roomFacts({ ...ROOM, map: "Some New Map 2" }), /^Some New Map 2 · /);
});

test("a running game is offered to watch where its host lets people", () => {
  assert.deepEqual(offerOf(ROOM), { link: "Join" });
  assert.deepEqual(offerOf({ ...ROOM, playing: true, watch: true }), { link: "Watch" });
  assert.deepEqual(offerOf({ ...ROOM, playing: true }), { closed: "In a game" });
  assert.deepEqual(offerOf({ ...ROOM, mode: "quick" }), { closed: "Full" });
});

test("the rooms come from the site's list, and none when it has none", async () => {
  const asked = [];
  const answer = { rooms: [ROOM], quick: ["1v1"] };
  const fetcher = async (url) => (asked.push(String(url)), answering(answer)());
  assert.deepEqual(await fetchList(HERE, { fetcher }), answer);
  await fetchList(HERE, { fetcher, mode: "quick" });
  const list = `https://site.example${LIST_PATH}`;
  assert.deepEqual(asked, [list, `${list}?mode=quick`]);
  const none = { rooms: [], quick: [] };
  const listFrom = (fetcher) => fetchList(HERE, { fetcher });
  assert.deepEqual(await listFrom(answering({}, false)), none);
  assert.deepEqual(await listFrom(answering({ rooms: "x" })), none);
  assert.deepEqual(await listFrom(() => Promise.reject(new Error("offline"))), none);
});

test("a site whose Worker has no quick match lists its rooms and offers none", async () => {
  const fetcher = answering({ rooms: [ROOM] });
  assert.deepEqual(await fetchList(HERE, { fetcher }), { rooms: [ROOM], quick: [] });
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

test("the list shows the other rooms, not our own, and says which are in a game", async () => {
  const s = section();
  const other = { ...ROOM, id: "bcdefghijklmnopqrstu", host: "bob", playing: true };
  const fetcher = answering({ rooms: [ROOM, other] });
  mountPublicRooms(s, { here: HERE, own: () => ROOM.id, fetcher, ...noTimer });
  await flush();
  assert.equal(s.hidden, false);
  assert.equal(s.list.children.length, 1);
  const [title, , state] = s.list.children[0].children;
  assert.equal(title.textContent, "bob's room");
  assert.deepEqual([state.tag, state.textContent], ["span", "In a game"]);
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

test("a quick match says so, and is full once two are in", async () => {
  const s = section();
  const quick = { ...ROOM, mode: "quick", shape: "1v1", kind: "phone", players: 1 };
  const full = { ...quick, id: "bcdefghijklmnopqrstu", players: 2 };
  const heard = [];
  const fetcher = answering({ rooms: [quick, full], quick: ["1v1"] });
  mountPublicRooms(s, { here: HERE, fetcher, onList: (l) => heard.push(l.quick), ...noTimer });
  await flush();
  const [open, closed] = s.list.children.map((row) => row.children);
  assert.equal(open[0].textContent, "amy's quick match");
  assert.equal(open[2].textContent, "Join");
  assert.deepEqual([closed[2].tag, closed[2].textContent], ["span", "Full"]);
  assert.deepEqual(heard, [["1v1"]]);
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

test("a room whose game starts gets a new row", () => {
  const list = new Element("ul");
  syncRows(list, [ROOM], rowOf);
  const [before] = list.children;
  syncRows(list, [{ ...ROOM, playing: true }], rowOf);
  assert.notEqual(list.children[0], before);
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
