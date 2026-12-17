import assert from "node:assert/strict";
import { test } from "node:test";
import { Gestures, releaseVelocity } from "./gestures.mjs";

// Runs a list of [what, id, x, y, t] steps and returns the event types seen.
function run(steps, g = new Gestures()) {
  const events = [];
  for (const [what, id, x, y, t] of steps) events.push(...g[what](id, x, y, t));
  return events;
}

const types = (events) => events.map((e) => e.type);

test("a short press without moving is a tap", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["move", 1, 103, 101, 50],
    ["up", 1, 103, 101, 120],
  ]);
  assert.deepEqual(events, [{ type: "tap", at: [103, 101] }]);
});

test("a long press without moving is nothing", () => {
  assert.deepEqual(
    run([
      ["down", 1, 100, 100, 0],
      ["up", 1, 100, 100, 900],
    ]),
    [],
  );
});

test("one finger moved pans from where it started, then step by step", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["move", 1, 120, 100, 16],
    ["move", 1, 140, 110, 32],
  ]);
  assert.deepEqual(events, [
    { type: "pan", from: [100, 100], to: [120, 100] },
    { type: "pan", from: [120, 100], to: [140, 110] },
  ]);
});

test("lifting a moving finger ends the pan with its velocity", () => {
  const events = run([
    ["down", 1, 0, 0, 0],
    ["move", 1, 20, 0, 20],
    ["move", 1, 40, 0, 40],
    ["up", 1, 60, 0, 60],
  ]);
  const end = events.at(-1);
  assert.equal(end.type, "panend");
  assert.deepEqual(end.velocity, [1000, 0]);
});

test("the velocity counts only the last stretch, so a finger that stopped does not fling", () => {
  const samples = [
    { at: [0, 0], t: 0 },
    { at: [100, 0], t: 50 },
    { at: [100, 0], t: 400 },
  ];
  assert.deepEqual(releaseVelocity(samples, 400, 100), [0, 0]);
});

test("two taps close in time and place are a tap and a double tap", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["up", 1, 100, 100, 80],
    ["down", 2, 105, 98, 200],
    ["up", 2, 105, 98, 260],
  ]);
  assert.deepEqual(types(events), ["tap", "secondtap", "doubletap"]);
});

test("two taps far apart are two taps", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["up", 1, 100, 100, 80],
    ["down", 2, 300, 100, 200],
    ["up", 2, 300, 100, 260],
  ]);
  assert.deepEqual(types(events), ["tap", "tap"]);
});

test("a double tap and move draws a selection box from the second touch", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["up", 1, 100, 100, 80],
    ["down", 2, 100, 100, 200],
    ["move", 2, 150, 140, 250],
    ["up", 2, 180, 160, 300],
  ]);
  assert.deepEqual(types(events), ["tap", "secondtap", "box", "boxend"]);
  assert.deepEqual(events.at(-1), { type: "boxend", from: [100, 100], to: [180, 160] });
});

test("two fingers spreading pinch with the scale of their distance", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["down", 2, 200, 100, 10],
    ["move", 2, 300, 100, 30],
  ]);
  assert.deepEqual(events, [
    { type: "pinch", from: [150, 100], to: [200, 100], scale: 2, rotation: 0 },
  ]);
});

test("two fingers turning report the turn counter-clockwise as positive", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["down", 2, 200, 100, 10],
    ["move", 2, 100, 0, 30], // a quarter turn counter-clockwise
  ]);
  assert.ok(Math.abs(events[0].rotation - Math.PI / 2) < 1e-9);
});

test("after a pinch the remaining finger pans on without a jump", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["down", 2, 200, 100, 10],
    ["up", 2, 200, 100, 50],
    ["move", 1, 110, 100, 70],
  ]);
  assert.deepEqual(events, [{ type: "pan", from: [100, 100], to: [110, 100] }]);
});

test("a second finger during a box cancels the box and pinches", () => {
  const events = run([
    ["down", 1, 100, 100, 0],
    ["up", 1, 100, 100, 80],
    ["down", 2, 100, 100, 200],
    ["move", 2, 150, 150, 250],
    ["down", 3, 300, 300, 260],
  ]);
  assert.deepEqual(types(events), ["tap", "secondtap", "box", "boxcancel"]);
});

const SECOND_DRAG = [
  ["down", 1, 100, 100, 0],
  ["up", 1, 100, 100, 80],
  ["down", 2, 100, 100, 200],
  ["move", 2, 150, 140, 250],
  ["up", 2, 180, 160, 300],
];

test("with a right second drag, a double tap and move is a right drag, not a box", () => {
  const events = run(SECOND_DRAG, new Gestures({ secondDrag: "right" }));
  assert.deepEqual(types(events), ["tap", "secondtap", "rdrag", "rdragend"]);
  assert.deepEqual(events.at(-1), { type: "rdragend", from: [100, 100], to: [180, 160] });
});

test("a second finger during a right drag cancels it", () => {
  const g = new Gestures({ secondDrag: "right" });
  const events = run([...SECOND_DRAG.slice(0, 4), ["down", 3, 300, 300, 260]], g);
  assert.deepEqual(types(events).slice(-2), ["rdrag", "rdragcancel"]);
});

test("a finger held still starts a box where it is, which then follows it", () => {
  const g = new Gestures();
  const events = run([["down", 1, 100, 100, 0]], g);
  events.push(...g.hold());
  events.push(
    ...run(
      [
        ["move", 1, 160, 150, 700],
        ["up", 1, 170, 160, 800],
      ],
      g,
    ),
  );
  assert.deepEqual(types(events), ["hold", "box", "boxend"]);
  assert.deepEqual(events[0], { type: "hold", at: [100, 100] });
});

test("holding after the finger moved, or with two fingers down, does nothing", () => {
  const moved = new Gestures();
  run(
    [
      ["down", 1, 100, 100, 0],
      ["move", 1, 130, 100, 20],
    ],
    moved,
  );
  assert.deepEqual(moved.hold(), []);
  const two = new Gestures();
  run(
    [
      ["down", 1, 100, 100, 0],
      ["down", 2, 200, 100, 10],
    ],
    two,
  );
  assert.deepEqual(two.hold(), []);
});

test("a held finger lifted without moving ends an empty box at its place", () => {
  const g = new Gestures();
  run([["down", 1, 100, 100, 0]], g);
  g.hold();
  assert.deepEqual(run([["up", 1, 100, 100, 600]], g), [
    { type: "boxend", from: [100, 100], to: [100, 100] },
  ]);
});
