import assert from "node:assert/strict";
import { test } from "node:test";
import { BuilderCopy } from "../reader/interface-reader.ts";
import { BuildAction, BuilderWord, BuildTarget } from "../reader/layout.ts";
import { addReclaimShards } from "./reclaim-shards.ts";
import { SHARD_FLOATS, ShardInstances } from "./shards.ts";
import { FULL_SIGHT, type ShownSight } from "./sight-watch.ts";

const WRECK = 5;
const FRAME = 1000;
const BLIND: ShownSight = { allyTeam: 1, sees: () => false, owns: () => true };

// The bits while one builder works on feature `target` at (100, 20, 200), of radius 30.
function bits({
  action = BuildAction.Reclaim as number,
  target = WRECK,
  time = FRAME,
  sight = FULL_SIGHT,
  full = true,
} = {}) {
  const builders = new BuilderCopy(1);
  builders.words[BuilderWord.actionTargetCountTeam] = action | (BuildTarget.Feature << 8);
  builders.words[BuilderWord.targetId] = target;
  builders.floats.set([100, 20, 200, 30], BuilderWord.target);
  builders.count = 1;
  const shards = new ShardInstances();
  shards.full = full;
  addReclaimShards(shards, builders, time, sight, (id) => id === WRECK);
  return Array.from({ length: shards.count }, (_, i) => [
    ...shards.data.subarray(i * SHARD_FLOATS, (i + 1) * SHARD_FLOATS),
  ]);
}

test("a few bits of metal rise over a wreck being reclaimed", () => {
  const all = bits();
  assert.ok(all.length > 0 && all.length < 14);
  for (const [x = 0, y = 0, z = 0] of all) {
    assert.ok(y > 20);
    assert.ok(Math.hypot(x - 100, z - 200) < 80);
  }
});

test("they are the same whenever the same frame is drawn, and move with time", () => {
  assert.deepEqual(bits(), bits());
  assert.notDeepEqual(bits(), bits({ time: FRAME + 1 }));
});

test("a tree, a repair, a place out of sight and the low preset have none", () => {
  assert.deepEqual(bits({ target: 6 }), []);
  assert.deepEqual(bits({ action: BuildAction.Repair }), []);
  assert.deepEqual(bits({ sight: BLIND }), []);
  assert.deepEqual(bits({ full: false }), []);
});
