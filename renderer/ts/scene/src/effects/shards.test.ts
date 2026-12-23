import assert from "node:assert/strict";
import { test } from "node:test";
import { ShotKind } from "../reader/layout.ts";
import { thrown } from "../testing/debris.ts";
import { SHARD_FLOATS, ShardFloat, ShardInstances } from "./shards.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";

const BORN = 100;
const SLOTS = 60;
const BLIND: ShownSight = { allyTeam: 1, sees: () => false, owns: () => false };
const OWNER: ShownSight = { ...BLIND, owns: () => true };

interface Case {
  age?: number;
  kind?: number;
  sight?: ShownSight;
  full?: boolean;
}

// The pieces drawn `age` frames after SLOTS projectiles were made.
function pieces({ age = 10, kind = ShotKind.Debris, sight = FULL_SIGHT, full = true }: Case = {}) {
  const shards = new ShardInstances();
  shards.full = full;
  shards.build(thrown({ born: BORN, slots: SLOTS, kind }), BORN + age, sight);
  return Array.from({ length: shards.count }, (_, i) =>
    shards.data.slice(i * SHARD_FLOATS, (i + 1) * SHARD_FLOATS),
  );
}

test("each piece the engine throws is drawn where it flies, a shell is not", () => {
  const all = pieces();
  assert.equal(all.length, SLOTS);
  // 10 frames at (1, 2, 0) from (400, 60, 400)
  assert.deepEqual([...(all[0] as Float32Array).subarray(0, 3)], [410, 80, 400]);
  assert.deepEqual(pieces({ kind: ShotKind.Cannon }), []);
});

test("none is drawn before it is thrown", () => {
  assert.deepEqual(pieces({ age: -0.5 }), []);
});

test("they cool as they fly", () => {
  const heat = (age: number) => pieces({ age })[0]?.[ShardFloat.heat] as number;
  assert.ok(heat(5) > heat(20));
  assert.equal(heat(60), 0);
});

test("those out of sight are not drawn, the team's own are", () => {
  assert.deepEqual(pieces({ sight: BLIND }), []);
  assert.equal(pieces({ sight: OWNER }).length, SLOTS);
});

test("the low preset has about a third of them, the same ones as they fly", () => {
  const seeds = (age: number) => pieces({ full: false, age }).map((p) => p[ShardFloat.seed]);
  assert.ok(seeds(10).length > SLOTS / 6 && seeds(10).length < SLOTS / 2);
  assert.deepEqual(seeds(10), seeds(30));
});
