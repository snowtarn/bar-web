import assert from "node:assert/strict";
import { test } from "node:test";
import { MATTER_SIZE, type TextureData, waveTexture } from "../../../scene/dist/index.js";
import { tiled } from "./ground-matter.ts";

// The red of each texel of a level, row by row.
function reds({ levels }: TextureData, mip: number): number[] {
  return Array.from(levels[mip]?.data ?? []).filter((_, i) => i % 4 === 0);
}

function level(side: number, values: number[]) {
  const data = Uint8Array.from(values.flatMap((v) => [v, 0, 0, 0]));
  return { width: side, height: side, data, bytesPerRow: side * 4, rowsPerImage: side };
}

test("a tiled texture has every level twice along each side", () => {
  const texture = tiled({ format: "rgba8unorm", levels: [level(2, [1, 2, 3, 4]), level(1, [5])] });
  assert.deepEqual(reds(texture, 0), [1, 2, 1, 2, 3, 4, 3, 4, 1, 2, 1, 2, 3, 4, 3, 4]);
  assert.deepEqual(reds(texture, 1), [5, 5, 5, 5]);
  assert.deepEqual(reds(texture, 2), [5]);
});

test("the waves tiled fill a layer of the matters", () => {
  const { levels } = tiled(waveTexture());
  assert.equal(levels[0]?.width, MATTER_SIZE);
  assert.equal(levels.length, Math.log2(MATTER_SIZE) + 1);
});
