import assert from "node:assert/strict";
import { test } from "node:test";
import { lasting, NO_EVENTS_MS, soundProblem } from "./sound-health.mjs";

// The sound as it is when all is well: started, running, files loaded, events arriving.
const well = (changes = {}) => ({
  muted: false,
  startTried: true,
  state: "running",
  bank: { failed: 0, loaded: 3 },
  events: 10,
  playingMs: NO_EVENTS_MS,
  expectsSound: true,
  ...changes,
});

test("a sound that plays has no problem, and a muted one none either", () => {
  assert.equal(soundProblem(well()), null);
  assert.equal(soundProblem(well({ muted: true, state: "suspended" })), null);
});

test("asked to start and still not running: the browser holds it back", () => {
  assert.equal(soundProblem(well({ state: "suspended" })), "blocked");
  assert.equal(soundProblem(well({ startTried: false, state: "none" })), null);
});

test("no sound file loaded and some failed: the sounds cannot be loaded", () => {
  assert.equal(soundProblem(well({ bank: { failed: 2, loaded: 0 } })), "failing");
  assert.equal(soundProblem(well({ bank: { failed: 2, loaded: 1 } })), null);
});

test("a minute of play and not one Sound event from a recording with sounds", () => {
  assert.equal(soundProblem(well({ events: 0 })), "no-events");
  assert.equal(soundProblem(well({ events: 0, playingMs: NO_EVENTS_MS - 1 })), null);
  assert.equal(soundProblem(well({ events: 0, expectsSound: false })), null);
});

test("only a problem that two checks in a row find counts", () => {
  const settled = lasting();
  const checks = ["blocked", null, "blocked", "blocked", null, null];
  assert.deepEqual(checks.map(settled), [null, null, null, "blocked", "blocked", null]);
});
