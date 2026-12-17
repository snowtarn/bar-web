import assert from "node:assert/strict";
import { test } from "node:test";
import { parseShot, parseShots } from "./shots.mjs";

test("an overview needs only its name", () => {
  assert.deepEqual(parseShot("all:overview"), { name: "all", kind: "overview" });
});

test("a unit shot has the unit, the distance and default angles", () => {
  assert.deepEqual(parseShot("ship:unit:1234:300"), {
    name: "ship",
    kind: "unit",
    unit: 1234,
    distance: 300,
    yaw: 0.6,
    pitch: 0.7,
  });
});

test("a point shot takes its own angles", () => {
  assert.deepEqual(parseShot("ground:point:100:200:50:1:0.3"), {
    name: "ground",
    kind: "point",
    x: 100,
    z: 200,
    distance: 50,
    yaw: 1,
    pitch: 0.3,
  });
});

test("an air shot looks at a point above the ground", () => {
  assert.deepEqual(parseShot("nuke:air:100:2000:200:300"), {
    name: "nuke",
    kind: "air",
    x: 100,
    y: 2000,
    z: 200,
    distance: 300,
    yaw: 0.6,
    pitch: 0.7,
  });
});

test("shots come in the address's order; bad ones are refused", () => {
  const shots = parseShots(new URLSearchParams("shot=a:overview&shot=b:point:1:2:3"));
  assert.deepEqual(
    shots.map((s) => s.name),
    ["a", "b"],
  );
  assert.throws(() => parseShot("a:unit:x:3"), /not a number/);
  assert.throws(() => parseShot("a:fly"), /unknown kind/);
});
