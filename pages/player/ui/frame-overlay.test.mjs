import assert from "node:assert/strict";
import { test } from "node:test";
import { overlayLines, ownPing } from "./frame-overlay.mjs";

const DRAWN = { models: 120, icons: 200, others: 12 };

test("the overlay's text: frame rate and time, drawn against simulated, units drawn", () => {
  const lines = overlayLines({
    meanMs: 16.7,
    maxMs: 33.4,
    drawnPerSecond: 59.9,
    simPerSecond: 30,
    drawn: DRAWN,
  });
  assert.deepEqual(lines, [
    "60 fps · 16.7 ms (max 33)",
    "drawn 60/s · sim 30/s",
    "units 332 drawn · 120 models",
    "",
  ]);
});

test("before two readings the rates are a dash, and no frames is no rate", () => {
  const [first, second] = overlayLines({
    meanMs: 0,
    maxMs: 0,
    drawnPerSecond: null,
    simPerSecond: null,
    drawn: DRAWN,
  });
  assert.equal(first, "0 fps · 0.0 ms (max 0)");
  assert.equal(second, "drawn –/s · sim –/s");
});

const FRAME = { meanMs: 16.7, maxMs: 20, drawnPerSecond: 60, simPerSecond: 30, drawn: DRAWN };

test("a game on a server adds our ping", () => {
  assert.equal(overlayLines({ ...FRAME, ping: 87.4 })[3], "ping 87 ms");
});

test("our ping is our own player's in the engine's table, none without our name or player", () => {
  const players = [
    { name: "Alice", ping: 40 },
    { name: "viewer", ping: 87 },
  ];
  assert.equal(ownPing(players, "viewer"), 87);
  assert.equal(ownPing(players, "Bob"), null);
  assert.equal(ownPing(players, null), null);
  assert.equal(ownPing(null, "viewer"), null);
});
