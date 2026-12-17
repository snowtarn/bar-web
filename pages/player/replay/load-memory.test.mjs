import assert from "node:assert/strict";
import { test } from "node:test";
import { loadMemory } from "./load-memory.mjs";

function storageOf() {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
}

test("a page's last load time is kept for that page only", () => {
  const storage = storageOf();
  const play = loadMemory(storage, "/play");
  assert.equal(play.last(), null);
  play.keep(49_712.4);
  assert.equal(play.last(), 49_712);
  assert.equal(loadMemory(storage, "/replays/engine").last(), null);
});
