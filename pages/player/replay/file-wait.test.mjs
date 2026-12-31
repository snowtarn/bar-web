import assert from "node:assert/strict";
import { test } from "node:test";
import { listenTo } from "../../usage/track.mjs";
import { createFileWaits, TOLD_MS } from "./file-wait.mjs";

const SCRIPT = { path: "pool/ab/cd.gz", name: "scripts/units/cormex.cob" };

// What is told of the engine having waited `ms` for SCRIPT, `seconds` into the game.
function toldAfter(ms, seconds) {
  const told = [];
  let now = 0;
  listenTo((name, fields) => told.push({ name, ...fields }));
  const waits = createFileWaits({ now: () => now, running: () => seconds });
  waits(SCRIPT);
  now += ms;
  waits(null);
  listenTo(null);
  return told;
}

test("a wait in the running game is a stall that names the file", () => {
  assert.deepEqual(toldAfter(900, 12), [
    { name: "stall", kind: "file-wait", ms: 900, file: SCRIPT.name },
  ]);
});

test("a short wait is not told, nor one before the game runs", () => {
  assert.deepEqual(toldAfter(TOLD_MS - 1, 12), []);
  assert.deepEqual(toldAfter(900, 0), []);
  assert.deepEqual(toldAfter(900, null), []);
});
