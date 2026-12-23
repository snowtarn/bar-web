import assert from "node:assert/strict";
import { test } from "node:test";
import { afterGame, stepOutcome } from "./step-outcome.mjs";

const at = (phase, ended) => ({ phase, ended });

test("the goal reached, a leave on purpose, a failure, and a step on the way", () => {
  assert.equal(stepOutcome(at("room"), "room"), "there");
  assert.equal(stepOutcome(at("idle", "leave-requested"), "room"), "left");
  assert.equal(stepOutcome(at("failed"), "room"), "failed");
  assert.equal(stepOutcome(at("idle", "kicked"), "room"), "failed");
  assert.equal(stepOutcome(at("joining"), "room"), "on");
});

test("a lobby that ended meanwhile is no failure of the request", () => {
  assert.equal(stepOutcome(null, "room"), "ended");
});

test("our room's game, in the frame once armed, is followed until it runs; a refused start fails", () => {
  assert.equal(stepOutcome(at("starting"), "playing"), "on");
  assert.equal(stepOutcome(at("playing"), "playing"), "there");
  assert.equal(stepOutcome(at("failed"), "playing"), "failed");
});

test("our room's game gone back into is ready, not armed", () => {
  assert.equal(stepOutcome(at("ready"), "armed"), "there");
  assert.equal(stepOutcome(at("armed"), "ready"), "on");
});

test("after a game the page goes back to the room the lobby keeps us in, else the list", () => {
  assert.equal(afterGame({ phase: "room" }), "room");
  assert.equal(afterGame({ phase: "ready" }), "wait");
  assert.equal(afterGame({ phase: "idle", ended: "battle-ended" }), "list");
  assert.equal(afterGame(null), "list");
});
