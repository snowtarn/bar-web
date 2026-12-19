import assert from "node:assert/strict";
import { test } from "node:test";
import { FIXTURE, layout } from "../testing/recording.ts";
import { baseHeights, heightmapPlace, withHeights, withoutHeights } from "./base-heights.ts";

// The fixture block as one patch: its heightmap is 3 x 2 vertices inside it.
const BASE = [{ offset: 0, bytes: FIXTURE }];

const heightsIn = (base: { offset: number; bytes: Uint8Array }[]) => {
  const found = baseHeights(base);
  return found && [...new Float32Array(found.heights.buffer)];
};

test("the heightmap's place is the block header's", () => {
  const { offset, width, height } = layout.heightmap;
  assert.deepEqual(heightmapPlace(BASE), { offset, width, height });
});

test("the heights are read from the patch that holds them", () => {
  assert.deepEqual(heightsIn(BASE), [-10, 4, 20, 30, 24, 50]);
});

test("without the heights, the patch around them is cut in two", () => {
  const { offset, width, height } = layout.heightmap;
  const cut = withoutHeights(BASE);
  assert.deepEqual(
    cut.map((p) => [p.offset, p.bytes.length]),
    [
      [0, offset],
      [offset + width * height * 4, FIXTURE.length - offset - width * height * 4],
    ],
  );
  assert.equal(baseHeights(cut), null);
});

test("other heights take the heightmap's place", () => {
  const heights = Float32Array.of(1, 2, 3, 4, 5, 6);
  assert.deepEqual(heightsIn(withHeights(withoutHeights(BASE), heights)), [1, 2, 3, 4, 5, 6]);
});
