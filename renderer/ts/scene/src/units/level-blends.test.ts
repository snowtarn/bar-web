import assert from "node:assert/strict";
import { test } from "node:test";
import { BLEND_MS, LevelBlends, MOST_BLENDS } from "./level-blends.ts";

const UNIT = 2;

// Blends with UNIT drawn at level 3 at time 0.
function blends(): LevelBlends {
  const b = new LevelBlends();
  b.reserveIds(MOST_BLENDS + 8);
  b.share(UNIT, 3, false);
  return b;
}

function shareAt(b: LevelBlends, now: number, level: number, drawn = true): number {
  b.begin(now);
  return b.share(UNIT, level, drawn);
}

test("a unit seen for the first time or again after a while is not blended", () => {
  const b = blends();
  assert.equal(shareAt(b, 10, 1, false), 1);
});

test("a new level is blended in over the one before", () => {
  const b = blends();
  assert.equal(shareAt(b, 1000, 2), 0);
  assert.equal(b.before(UNIT), 3);
  assert.equal(shareAt(b, 1000 + BLEND_MS / 2, 2), 0.5);
  assert.equal(b.before(UNIT), 3);
  assert.equal(shareAt(b, 1000 + BLEND_MS, 2), 1);
});

test("no more than the most are blended at once", () => {
  const b = blends();
  for (let id = 0; id <= MOST_BLENDS; id++) b.share(id, 3, false);
  b.begin(1000);
  const shares = Array.from({ length: MOST_BLENDS + 1 }, (_, id) => b.share(id, 2, true));
  assert.equal(shares[MOST_BLENDS - 1], 0);
  assert.equal(shares[MOST_BLENDS], 1);
});
