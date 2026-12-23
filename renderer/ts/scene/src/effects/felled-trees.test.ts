import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENT_RECORD_WORDS, EventWord, FeatureEventFlags } from "../reader/layout.ts";
import { upOf } from "../reader/orientation.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { EPOCH, Read, TREE_AT, WEAPONS, Weapon } from "../testing/felled-tree.ts";
import { FALL_FRAMES, type FelledTree, FelledTrees } from "./felled-trees.ts";

const NEVER = Number.POSITIVE_INFINITY;
const LYING = 6.1;
const SECOND = EVENT_RECORD_WORDS; // where the second event starts

function trees(...reads: Read[]): FelledTrees {
  const t = new FelledTrees(() => 40);
  t.setWeapons(WEAPONS);
  for (const read of reads) take(t, read);
  return t;
}

function take(t: FelledTrees, read: Read): void {
  t.read(read.events, EPOCH, read.features);
}

function burnsFrom(...reads: Read[]): number {
  return trees(...reads).at(0).burns;
}

/** The slope (sideways over up) tree 2 is drawn at, or null if it is not turned. */
function drawnSlope(t: FelledTrees, time: number): number | null {
  let slope: number | null = null;
  t.turnFalling(time, (_, orientation) => {
    const [x = 0, y = 0] = upOf(orientation, 0, new Float32Array(3));
    slope = x / y;
  });
  return slope;
}

test("a tree gone and made again in the same place in the same frame was felled", () => {
  const t = trees(new Read().felling(100));
  const { id, felled, x, y, z } = t.at(0);
  assert.equal(t.count, 1);
  assert.deepEqual([id, felled, x, y, z], [2, 100, ...TREE_AT]);
});

test("a feature only made, or made again later, was not felled", () => {
  const made = new Read().feature(100, 2, FeatureEventFlags.Created);
  const later = new Read()
    .feature(100, 1, FeatureEventFlags.Removed)
    .feature(130, 2, FeatureEventFlags.Created);
  assert.equal(trees(made).count, 0);
  assert.equal(trees(later).count, 0);
});

test("the feature table announced after a seek, its events without places, fells nothing", () => {
  const seek = new Read()
    .feature(100, 1, FeatureEventFlags.Removed)
    .feature(100, 2, FeatureEventFlags.Created);
  seek.events.floats.fill(0, EventWord.position, EventWord.position + 3);
  seek.events.floats.fill(0, SECOND + EventWord.position, SECOND + EventWord.position + 3);
  assert.equal(trees(seek).count, 0);
});

test("a tree felled by an explosion burns from then on", () => {
  assert.equal(burnsFrom(new Read().felling(100).explosion(100, 40)), 100);
});

test("a crushed tree does not burn, nor one beside a harmless or distant explosion", () => {
  assert.equal(burnsFrom(new Read().felling(100)), NEVER);
  assert.equal(burnsFrom(new Read().felling(100).explosion(100, 10, Weapon.harmless)), NEVER);
  assert.equal(burnsFrom(new Read().felling(100).explosion(100, 80)), NEVER);
});

test("a burning tree's own explosion shows it burns since it was felled", () => {
  const own = new Read().tree(2, 100, 0).explosion(110, 8, Weapon.treeFire);
  assert.equal(burnsFrom(new Read().felling(100), own), 100);
});

test("another burning tree's explosion does not set a felled tree alight", () => {
  const next = new Read().tree(2, 100, 0).explosion(110, 18, Weapon.treeFire);
  assert.equal(burnsFrom(new Read().felling(100), next), NEVER);
});

test("an explosion that reaches a felled tree later lights it then", () => {
  const later = new Read().tree(2, 100, 0).explosion(200, 10);
  assert.equal(burnsFrom(new Read().felling(100), later), 200);
});

test("a fire lasts as long as the gadget's: 130 frames times 1.2 to 2.8 after the fall", () => {
  const { fades, ends } = trees(new Read().felling(100).explosion(100, 0)).at(0);
  assert.ok(ends >= 155 + 156 && ends <= 155 + 364, `ends at ${ends}`);
  assert.ok(fades < ends);
});

test("a tree that sinks or goes stops burning", () => {
  const burning = () => new Read().felling(100).explosion(100, 0);
  assert.equal(trees(burning(), new Read().tree(2, 180, LYING, 3)).at(0).ends, 180);
  assert.equal(trees(burning(), new Read()).at(0).gone, true);
});

test("a tree stands until its turn is known, then falls in 40 frames and is left", () => {
  const t = trees(new Read().felling(100));
  assert.equal(drawnSlope(t, 120), null);
  take(t, new Read().tree(2, 130, LYING));
  const slopeAt = (time: number) => drawnSlope(t, time)?.toFixed(1);
  assert.equal(slopeAt(130), "0.1");
  assert.equal(slopeAt(150), "1.6");
  assert.equal(slopeAt(130 + FALL_FRAMES), "6.1");
  assert.equal(drawnSlope(t, 171), null);
});

test("a tree found half turned falls all the way", () => {
  const t = trees(new Read().felling(100), new Read().tree(2, 125, 2));
  assert.equal(drawnSlope(t, 170)?.toFixed(1), "6.1");
});

// The first read after a seek holds the last frames' events.
test("after a restart a tree that lies burns only if its own explosion is among the events", () => {
  const lying = () => new Read().tree(2, 60, LYING);
  const t = trees(new Read().felling(20).explosion(20, 0));
  t.restart();
  take(t, lying());
  assert.equal(t.count, 0);
  t.restart();
  take(t, lying().explosion(100, 8, Weapon.treeFire));
  const { burns, ends, turns } = t.at(0) as FelledTree;
  assert.deepEqual([burns, turns], [5, Number.NEGATIVE_INFINITY]);
  assert.ok(ends >= 130);
});

test("an own explosion of a tree not known, long after a restart, starts no fire", () => {
  const t = trees(new Read(), new Read().tree(2, 60, LYING).explosion(100, 8, Weapon.treeFire));
  assert.equal(t.count, 0);
});

test("a read and a turn of falling trees allocate nothing", () => {
  const t = trees(new Read().felling(100).explosion(100, 0));
  const read = new Read().tree(2, 130, LYING);
  const place = () => {};
  const bytes = bytesPerCall(() => {
    take(t, read);
    t.turnFalling(140, place);
  });
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per call`);
});
