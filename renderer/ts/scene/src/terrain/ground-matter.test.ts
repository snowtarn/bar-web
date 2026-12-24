import assert from "node:assert/strict";
import { test } from "node:test";
import { MATTERS, type Matter, matterTexture } from "./ground-matter.ts";

const SIZE = 64;

/** One channel (0 to 3) of a level's texels. */
function channel(matter: Matter, mip: number, which: number): number[] {
  const data = matterTexture(matter, SIZE).levels[mip]?.data as Uint8Array;
  return [...data].filter((_, i) => i % 4 === which);
}

const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
const largest = (values: number[]): number => Math.max(...values.map(Math.abs));

for (const matter of MATTERS) {
  test(`${matter}: has relief, and is flat and as bright as the map from afar`, () => {
    assert.ok(new Set(channel(matter, 0, 0)).size > 20);
    const { levels } = matterTexture(matter, SIZE);
    assert.equal(levels.length, 7); // 64 to 1
    for (const value of levels[6]?.data ?? []) assert.ok(Math.abs(value - 127.5) < 8, `${value}`);
  });

  test(`${matter}: repeats without a seam`, () => {
    const heights = channel(matter, 0, 2);
    const steps = (from: number, to: number) =>
      mean(
        Array.from({ length: SIZE }, (_, y) =>
          Math.abs((heights[y * SIZE + from] as number) - (heights[y * SIZE + to] as number)),
        ),
      );
    const inside = largest([8, 20, 33, 47].map((x) => steps(x, x + 1)));
    assert.ok(steps(SIZE - 1, 0) < 2 * inside + 2);
  });
}

test("a layer is the same every time it is made", () => {
  assert.deepEqual(matterTexture("rock", 16), matterTexture("rock", 16));
});
