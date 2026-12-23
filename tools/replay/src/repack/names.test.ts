import assert from "node:assert/strict";
import { test } from "node:test";
import { tank } from "../testing/format7-game.ts";
import { NamesOnSight } from "./names.ts";

const TANK = { def: 12, bytes: Uint8Array.of(1) };
const PLANE = { def: 13, bytes: Uint8Array.of(2) };
const NOTHING = new Uint32Array(0);

test("a type's names come with its first unit, once", () => {
  const names = new NamesOnSight([TANK, PLANE]);
  assert.deepEqual(names.of(NOTHING), []);
  assert.deepEqual(names.of(tank(1, { x: 0 })), [TANK]);
  assert.deepEqual(names.of(tank(1, { x: 0 })), []);
});

test("names of a type without a unit are not lost silently", () => {
  const names = new NamesOnSight([TANK, PLANE]);
  names.of(tank(1, { x: 0 }));
  assert.throws(() => names.finish(), /without a unit: 13/);
});
