// The hand-made files must read back with renderer/ts/assets' own readers (from
// source: Node runs the TypeScript directly).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readDds } from "../../../../renderer/ts/assets/src/dds.ts";
import { readS3o } from "../../../../renderer/ts/assets/src/s3o.ts";
import { readTga } from "../../../../renderer/ts/assets/src/tga.ts";
import {
  bc3Dds,
  bgraDds,
  boxGeometry,
  iconTga,
  syntheticFiles,
  TEX1,
  unoccluded,
} from "./assets.mjs";

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const minus = (a, b) => a.map((x, i) => x - b[i]);

test("a box's faces turn counter-clockwise seen from outside", () => {
  const { vertices, indices } = boxGeometry([0, 0, 0], [1, 2, 3], 0, 1);
  for (let q = 0; q < indices.length; q += 4) {
    const [p0, p1, p2] = [0, 1, 2].map((k) => vertices[indices[q + k]].slice(0, 3));
    const normal = vertices[indices[q]].slice(3, 6);
    const turn = cross(minus(p1, p0), minus(p2, p0));
    assert.ok(turn[0] * normal[0] + turn[1] * normal[1] + turn[2] * normal[2] > 0, `face ${q / 4}`);
  }
});

test("the tank reads back with its two pieces, the turret on the hull", () => {
  const model = readS3o(syntheticFiles().get("objects3d/tank.s3o"));
  assert.deepEqual(
    model.pieces.map((p) => [p.name, p.parent, p.offset, p.indexCount]),
    [
      ["base", -1, [0, 0, 0], 36],
      ["turret", 0, [0, 10, 4], 36],
    ],
  );
  assert.deepEqual(model.textures, ["synthetic_color.dds", "synthetic_other.dds"]);
});

test("the textures read back as BC3 with every mip and as BGRA", () => {
  const colour = readDds(bc3Dds(64, TEX1));
  assert.deepEqual([colour.format, colour.width, colour.mipLevelCount], ["bc3-rgba-unorm", 64, 7]);
  assert.equal(readDds(bgraDds(4, [1, 2, 3, 4])).format, "bgra8unorm");
});

test("texture coordinates carry no occlusion, as BAR encodes it", () => {
  const u = Math.fround(unoccluded(0.3));
  assert.ok(Math.abs(u - 0.3) < 1 / 16384);
  assert.ok((u * 16384) % 1 > 0.99);
});

test("the icon is a white diamond on transparent pixels, top row first", () => {
  const image = readTga(iconTga(16));
  const alpha = (x, y) => image.data[(y * 16 + x) * 4 + 3];
  assert.deepEqual([image.width, image.height], [16, 16]);
  assert.deepEqual([alpha(0, 0), alpha(8, 8), alpha(8, 1), alpha(15, 15)], [0, 255, 255, 0]);
  assert.deepEqual(
    [...image.data.subarray((8 * 16 + 8) * 4, (8 * 16 + 8) * 4 + 3)],
    [255, 255, 255],
  );
});
