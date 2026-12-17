import assert from "node:assert/strict";
import { test } from "node:test";
import {
  againAddress,
  GAMES_KEY,
  gameAddress,
  gameRecord,
  newGameId,
  recordEnd,
  recordStart,
} from "./game-record.mjs";

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, String(v)),
  };
}

const start = (storage, id) =>
  recordStart(storage, id, {
    choices: { map: "Hooked" },
    heading: { title: "Hooked" },
    started: 1,
  });

test("a game's id is twelve letters and digits", () => {
  assert.match(newGameId(), /^[0-9a-z]{12}$/);
});

test("a started game is found by its id, not yet ended", () => {
  const storage = memoryStorage();
  start(storage, "a1");
  assert.deepEqual(gameRecord(storage, "a1"), {
    id: "a1",
    choices: { map: "Hooked" },
    heading: { title: "Hooked" },
    started: 1,
    result: null,
    frame: 0,
  });
  assert.equal(gameRecord(storage, "b2"), null);
});

test("the end is kept; leaving afterwards does not change it", () => {
  const storage = memoryStorage();
  start(storage, "a1");
  recordEnd(storage, "a1", { result: "won", frame: 900 });
  recordEnd(storage, "a1", { result: null, frame: 1200 });
  assert.equal(gameRecord(storage, "a1").result, "won");
  assert.equal(gameRecord(storage, "a1").frame, 900);
});

test("only the newest twenty games are kept", () => {
  const storage = memoryStorage();
  for (let i = 0; i < 25; i++) start(storage, `g${i}`);
  assert.equal(gameRecord(storage, "g4"), null);
  assert.ok(gameRecord(storage, "g5"));
  assert.ok(gameRecord(storage, "g24"));
});

test("unreadable storage counts as no games", () => {
  const storage = memoryStorage();
  storage.setItem(GAMES_KEY, "{not json");
  assert.equal(gameRecord(storage, "a1"), null);
  start(storage, "a1");
  assert.ok(gameRecord(storage, "a1"));
});

test("a game's address carries its id; playing again drops it", () => {
  const here = "https://site.test/skirmish?map=Hooked";
  const game = gameAddress(here, "a1");
  assert.equal(game, "https://site.test/skirmish?map=Hooked&game=a1");
  assert.equal(againAddress(game), here);
});

test("playing again at once asks for a start; a new game drops it", () => {
  const game = "https://site.test/skirmish?map=Hooked&game=a1";
  const again = againAddress(game, { start: true });
  assert.equal(again, "https://site.test/skirmish?map=Hooked&start=1");
  assert.equal(againAddress(again), "https://site.test/skirmish?map=Hooked");
});
