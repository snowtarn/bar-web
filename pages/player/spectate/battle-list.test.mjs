import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CREATE_STEPS,
  gameLabel,
  JOIN_STEPS,
  listKey,
  ORDERS,
  roomFacts,
  roomRowOf,
  rowOf,
  shownBattles,
  splitBattles,
  stepStates,
  withElapsed,
} from "./battle-list.mjs";

const BATTLE = {
  id: 7,
  title: "8v8 | Min chev: 2",
  map: "Forge v2.3",
  game: "Beyond All Reason test-32189-2da8472",
  engine: "2026.11.06",
  host: "Host[EU1][000]",
  slots: 16,
  spectators: 3,
  gameSeconds: 600,
  joinable: true,
};

test("a game version is shortened to its test number", () => {
  assert.equal(gameLabel(BATTLE.game), "BAR test-32189");
  assert.equal(gameLabel("Other Game 1.0"), "Other Game 1.0");
});

test("a row says what the lobby knows, with the game time moving on", () => {
  const row = rowOf(BATTLE, 5);
  assert.equal(row.where, "Forge v2.3 · BAR test-32189");
  assert.equal(row.who, "Host[EU1][000] · 16 slots · 3 spectators");
  assert.equal(row.time, "10:05");
  assert.equal(row.engine, "2026.11.06");
});

test("a battle whose start was not seen shows no time", () => {
  assert.equal(rowOf({ ...BATTLE, gameSeconds: undefined }).time, "");
});

test("the list is drawn again for a new battle, not for the clock", () => {
  const key = listKey([BATTLE]);
  assert.equal(listKey([{ ...BATTLE, gameSeconds: 700 }]), key);
  assert.notEqual(listKey([{ ...BATTLE, spectators: 4 }]), key);
  assert.notEqual(listKey([{ ...BATTLE, ours: true }]), key); // our own room, once known
});

test("the steps before the current one are done", () => {
  assert.deepEqual(
    stepStates("joining").map((s) => s.state),
    ["done", "done", "now", "todo"],
  );
});

test("our room's steps follow the lobby's opening, the room and the arming", () => {
  assert.deepEqual(
    stepStates("armed", CREATE_STEPS).map((s) => s.state),
    ["done", "done", "done", "now"],
  );
});

const ROOM = {
  ...BATTLE,
  running: false,
  passworded: true,
  playerJoinable: true,
};

test("an open room says its slots, spectators and password (the lobby does not say who plays)", () => {
  const row = roomRowOf(ROOM);
  assert.equal(row.who, "Host[EU1][000] · 16 slots · 3 spectators · password");
  assert.equal(row.joinable, true);
});

test("a running battle's view says how long it has run", () => {
  const facts = new Map(roomFacts({ ...BATTLE, running: true }, 5));
  assert.equal(facts.get("Running"), "for 10:05");
  assert.equal(facts.get("Game"), "BAR test-32189");
  assert.equal(facts.has("Players"), false);
  const unseen = new Map(roomFacts({ ...BATTLE, running: true, gameSeconds: undefined }));
  assert.equal(unseen.get("Running"), "since before you logged in");
});

test("an open room's view says that its players show once in it; its password is a field", () => {
  const facts = new Map(roomFacts(ROOM));
  assert.equal(facts.has("Password"), false);
  assert.equal(facts.get("Slots"), "16");
  assert.equal(facts.get("Players"), "shown once you are in the room");
  assert.equal(facts.has("Running"), false);
});

test("the list is split into running battles and open rooms", () => {
  const { running, rooms } = splitBattles([{ ...BATTLE, running: true }, ROOM]);
  assert.deepEqual([running.length, rooms.length], [1, 1]);
});

test("a join's steps follow the room", () => {
  assert.deepEqual(
    stepStates("room", JOIN_STEPS).map((s) => s.state),
    ["done", "done", "now", "todo"],
  );
});

test("the current step says how long it has taken, after a few seconds", () => {
  assert.equal(withElapsed("Joining", 3), "Joining");
  assert.equal(withElapsed("Joining", 42.7), "Joining · 42 s so far");
  assert.equal(withElapsed("Joining", 80), "Joining · 1 min 20 s so far");
  const [first, second] = stepStates("preparing", JOIN_STEPS, 80);
  assert.match(first.text, /1 min 20 s so far$/);
  assert.doesNotMatch(second.text, /so far/);
});

const listed = (over) => ({
  id: 1,
  title: "8v8",
  map: "Supreme Isthmus",
  slots: 16,
  spectators: 0,
  running: true,
  joinable: true,
  ...over,
});

test("the lists are searched by title and map, every word, any case", () => {
  const battles = [
    listed({ id: 1, title: "Newbies 4v4", map: "Red Comet" }),
    listed({ id: 2, title: "1v1", map: "Comet Catcher" }),
    listed({ id: 3, title: "FFA", map: "Throne" }),
  ];
  const ids = (search) => shownBattles(battles, { search }).map((b) => b.id);
  assert.deepEqual(ids("comet"), [1, 2]);
  assert.deepEqual(ids("COMET red"), [1]);
  assert.deepEqual(ids("  "), [1, 2, 3]);
});

test("the lists are ordered by spectators, slots or game time; joinable ones and ours first", () => {
  const battles = [
    listed({ id: 1, spectators: 1, slots: 16, gameSeconds: 60 }),
    listed({ id: 2, spectators: 5, slots: 2 }),
    listed({ id: 3, spectators: 9, slots: 8, gameSeconds: 600, joinable: false }),
    listed({ id: 4, running: false, playerJoinable: true, ours: true }),
  ];
  const ids = (order) => shownBattles(battles, { order }).map((b) => b.id);
  assert.deepEqual(ids("spectators"), [4, 2, 1, 3]);
  assert.deepEqual(ids("size"), [4, 1, 2, 3]);
  assert.deepEqual(ids("age"), [4, 1, 2, 3]);
  assert.deepEqual(Object.keys(ORDERS), ["spectators", "size", "age"]);
});
