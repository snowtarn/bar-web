import assert from "node:assert/strict";
import { test } from "node:test";
import { minimapTexture } from "./minimap.mjs";

const level = { width: 4, height: 4, data: new Uint8Array(8), bytesPerRow: 8, rowsPerImage: 1 };
const decode = (l) => ({ ...l, decoded: true });

test("BC1 levels go to the GPU as they are", () => {
  assert.deepEqual(minimapTexture([level], true, decode), {
    format: "bc1-rgba-unorm",
    levels: [level],
  });
});

test("without BC every level is decoded to RGBA", () => {
  const texture = minimapTexture([level, level], false, decode);
  assert.equal(texture.format, "rgba8unorm");
  assert.deepEqual(
    texture.levels.map((l) => l.decoded),
    [true, true],
  );
});
