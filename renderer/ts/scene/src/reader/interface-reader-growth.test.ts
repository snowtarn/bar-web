// The reader makes room in the copies it fills: for the units of the frame it
// copies, the projectile slots in use and the feature slots written.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureReader } from "../testing/fixture-block.ts";
import { FeatureCopy } from "./feature-copies.ts";
import { BuilderCopy, FrameCopy } from "./interface-reader.ts";
import { EventCopy, ProjectileCopy } from "./shot-copies.ts";
import { ViewCopy } from "./view-copy.ts";

test("a frame is copied whole into a copy that had room for none", () => {
  const { reader } = fixtureReader();
  const small = new FrameCopy(0);
  const full = new FrameCopy(reader.capacity);
  assert.equal(reader.readLatest(small), true);
  reader.readLatest(full);
  assert.ok(small.unitCount > 0);
  assert.deepEqual(
    [...small.words.subarray(0, small.unitCount * 8)],
    [...full.words.subarray(0, full.unitCount * 8)],
  );
});

test("the largest id of a frame bounds what is indexed by id", () => {
  const { reader } = fixtureReader();
  const copy = new FrameCopy(0);
  reader.readLatest(copy);
  assert.equal(copy.idLimit(), 4); // the fixture's units are 0 to 3
});

test("projectile slots are copied into a copy that had room for none", () => {
  const { reader } = fixtureReader();
  const small = new ProjectileCopy(0);
  const full = new ProjectileCopy(reader.projectileCapacity);
  assert.equal(reader.readProjectiles(small), reader.readProjectiles(full));
  assert.deepEqual([...small.words.subarray(0, 32)], [...full.words.subarray(0, 32)]);
  assert.ok(small.capacity >= 2);
});

test("feature slots are copied into a copy that had room for none", () => {
  const { reader } = fixtureReader();
  const events = new EventCopy(reader.eventCapacity);
  reader.readEvents(events);
  const small = new FeatureCopy(0);
  const full = new FeatureCopy(reader.featureCapacity);
  assert.equal(reader.readFeatures(small, events), reader.readFeatures(full, events));
  assert.deepEqual([...small.changed.subarray(0, 3)], [...full.changed.subarray(0, 3)]);
  assert.ok(small.capacity >= 4);
});

test("builders are copied into a copy that had room for none", () => {
  const { reader } = fixtureReader();
  const small = new BuilderCopy(0);
  const full = new BuilderCopy(Math.max(1, reader.builderCapacity));
  reader.readBuilders(small);
  reader.readBuilders(full);
  assert.equal(small.count, full.count);
  assert.deepEqual([...small.words.subarray(0, 16)], [...full.words.subarray(0, 16)]);
});

function viewOf(slots: number) {
  const { reader } = fixtureReader();
  const grid = reader.viewGrid();
  return { reader, view: new ViewCopy(slots, grid.width, grid.height, grid.cellSize) };
}

test("a view copy with more room than the block has units reads what the block holds", () => {
  const small = viewOf(4);
  const roomy = viewOf(1000);
  small.reader.readView(small.view);
  roomy.reader.readView(roomy.view);
  assert.deepEqual([...roomy.view.flags.subarray(0, 4)], [...small.view.flags]);
  assert.equal(roomy.view.flags[4], 0);
});

test("a view copy that grew reads the unit flags and the radar errors again", () => {
  const { reader, view } = viewOf(2);
  reader.readView(view);
  assert.equal(reader.readView(view), false); // nothing new
  view.reserve(8);
  assert.equal(reader.readView(view), true);
  assert.deepEqual([view.flags[1], view.flags[3]], [6, 31]);
  const error = new Float32Array(3);
  assert.equal(view.radarError(1, error, 0), true);
});
