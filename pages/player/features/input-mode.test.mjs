import assert from "node:assert/strict";
import { test } from "node:test";
import { createInputMode, IDLE, nextMode } from "./input-mode.mjs";

const run = (...events) => events.reduce(nextMode, IDLE);
const attack = { type: "choose-command", commandId: 20 };

test("choosing a command or a building sets the mode", () => {
  assert.deepEqual(run(attack), { kind: "command", commandId: 20 });
  assert.deepEqual(run({ type: "choose-build", def: 7 }), { kind: "build", def: 7 });
  assert.deepEqual(run(attack, { type: "choose-build", def: 7 }), { kind: "build", def: 7 });
});

test("an order given ends the mode, unless it was queued", () => {
  assert.equal(run(attack, { type: "issued", queued: false }), IDLE);
  assert.deepEqual(run(attack, { type: "issued", queued: true }), run(attack));
  assert.equal(run({ type: "issued", queued: false }), IDLE);
});

test("cancel goes back to idle from any mode", () => {
  assert.equal(run(attack, { type: "cancel" }), IDLE);
  assert.equal(run({ type: "drag-start", drag: "box" }, { type: "cancel" }), IDLE);
});

test("a drag ends in the mode it started from", () => {
  const dragging = run(attack, { type: "drag-start", drag: "formation" });
  assert.equal(dragging.kind, "drag");
  assert.deepEqual(nextMode(dragging, { type: "drag-end" }), run(attack));
});

test("a drag ignores choices until it ends", () => {
  const dragging = run({ type: "drag-start", drag: "box" });
  assert.equal(nextMode(dragging, attack), dragging);
});

test("the page's mode tells each change once", () => {
  const seen = [];
  const mode = createInputMode((s) => seen.push(s.kind));
  mode.send(attack);
  mode.send({ type: "issued", queued: true });
  mode.send({ type: "cancel" });
  assert.deepEqual(seen, ["command", "idle"]);
  assert.equal(mode.state, IDLE);
});
