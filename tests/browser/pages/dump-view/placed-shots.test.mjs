import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { InterfaceReader } from "../../../../renderer/ts/scene/dist/index.js";
import { EventCopy, ProjectileCopy } from "../../../../renderer/ts/scene/src/reader/shot-copies.ts";
import { parsePlaced, writeLine, writeProjectile } from "./placed-shots.mjs";

const FIXTURE = new URL("../../../fixtures/render-interface/v13-block.bin", import.meta.url);
const block = () => Uint8Array.from(readFileSync(FIXTURE)).buffer;

function projectiles(buffer) {
  const copy = new ProjectileCopy(1024);
  new InterfaceReader(buffer, 0).readProjectiles(copy);
  return copy;
}

function events(buffer) {
  const copy = new EventCopy(1024);
  new InterfaceReader(buffer, 0).readEvents(copy);
  return copy;
}

const PLACED = { position: [1, 2, 3], velocity: [10, 0, 5] };

test("reads a placed shot: its direction by yaw and pitch", () => {
  const { weapon, position, velocity } = parsePlaced("gun:1:2:3:0:90:20");
  assert.equal(weapon, "gun");
  assert.deepEqual(position, [1, 2, 3]);
  assert.deepEqual(velocity.map(Math.round), [0, 20, 0]);
  assert.throws(() => parsePlaced("gun:1:2"), /not WEAPON/);
});

test("a projectile written into a block is read in a slot of its own", () => {
  const buffer = block();
  const slot = projectiles(buffer).slotsInUse;
  writeProjectile(buffer, { id: 7, kind: 1 }, PLACED, 99);
  const { slotsInUse, words, floats } = projectiles(buffer);
  const record = slot * (words.length / 1024);
  assert.equal(slotsInUse, slot + 1);
  assert.equal(words[record + 1], 99);
  assert.equal(words[record + 3], 1 | (255 << 8) | (7 << 16));
  assert.deepEqual([...floats.subarray(record + 4, record + 10)], [1, 2, 3, 10, 0, 5]);
});

test("a line written into a block is the latest event, from its place as far as its speed", () => {
  const buffer = block();
  const before = events(buffer).count;
  writeLine(buffer, { id: 7, kind: 11, thickness: 2 }, PLACED, 99);
  const { words, floats, count } = events(buffer);
  const last = (count - 1) * (words.length / 1024);
  assert.equal(count, before + 1);
  assert.deepEqual([...floats.subarray(last + 2, last + 9)], [1, 2, 3, 11, 2, 8, 2]);
});
