import assert from "node:assert/strict";
import { test } from "node:test";
import type { IconTypeInfo, UnitDefInfo } from "../reader/records.ts";
import {
  ATLAS_CELLS,
  ATLAS_LEVELS,
  CELL,
  cellLevels,
  cellOrigin,
  IconAtlas,
  scaleIntoCell,
} from "./icon-atlas.ts";

function solid(width: number, height: number, rgba: number[]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

const pixel = (cell: Uint8Array, x: number, y: number) => [
  ...cell.subarray((y * CELL + x) * 4, (y * CELL + x) * 4 + 4),
];

test("an image twice the cell's size is averaged down to it", () => {
  const cell = scaleIntoCell(solid(CELL * 2, CELL * 2, [200, 100, 50, 255]));
  assert.deepEqual(pixel(cell, 0, 0), [200, 100, 50, 255]);
  assert.deepEqual(pixel(cell, CELL - 1, CELL - 1), [200, 100, 50, 255]);
});

test("a wide image keeps its aspect, centred, transparent above and below", () => {
  const cell = scaleIntoCell(solid(CELL * 2, CELL, [255, 255, 255, 255]));
  assert.equal(pixel(cell, 10, 0)[3], 0);
  assert.equal(pixel(cell, 10, CELL / 2)[3], 255);
  assert.equal(pixel(cell, 10, CELL - 1)[3], 0);
});

test("transparent pixels do not darken the colour of the edge", () => {
  const image = solid(2, 1, [0, 0, 0, 0]);
  image.data.set([255, 255, 255, 255], 0); // left white, right transparent black
  const cell = scaleIntoCell({ ...image, width: 2, height: 1 });
  const edge = pixel(cell, CELL / 2 - 1, CELL / 2);
  assert.deepEqual(edge.slice(0, 3), [255, 255, 255]);
});

const type = (name: string, bitmap: string, size = 1): IconTypeInfo => ({
  present: true,
  radiusAdjust: false,
  size,
  distance: 1,
  drawOrder: 0,
  texCoords: [0, 0, 1, 1],
  name,
  bitmap,
});

const def = (id: number, iconType: number): UnitDefInfo => ({
  id,
  present: id > 0,
  modelKnown: false,
  canFly: false,
  building: false,
  techLevel: 0,
  commander: false,
  footprintX: 16,
  footprintZ: 16,
  height: 10,
  radius: 5,
  iconType,
  name: `unit${id}`,
  model: "",
  textures: ["", ""],
});

test("definitions sharing a bitmap share its cell once it is loaded", () => {
  const atlas = new IconAtlas();
  atlas.setTables(
    [type("default", "d.png"), type("tank", "tank.png", 1.5)],
    [def(0, 0), def(1, 1), def(2, 1), def(3, 0)],
  );
  assert.deepEqual([...atlas.cell], [-1, -1, -1, -1]);
  assert.deepEqual(atlas.shapes[1], {
    size: 1.5,
    radiusAdjust: false,
    isDefault: false,
    radius: 5,
  });
  assert.equal(atlas.shapes[3]?.isDefault, true);
  assert.equal(atlas.shapes[0], null); // id 0 is not a definition
  assert.equal(atlas.add("tank.png", solid(4, 4, [255, 255, 255, 255]))?.cell, 0);
  assert.deepEqual([...atlas.cell], [-1, 0, 0, -1]);
  assert.equal(atlas.add("tank.png", solid(4, 4, [255, 255, 255, 255])), null); // once
  assert.equal(atlas.add("d.png", solid(4, 4, [255, 255, 255, 255]))?.cell, 1);
  assert.deepEqual([...atlas.cell], [-1, 0, 0, 1]);
});

test("tables read again keep the loaded cells", () => {
  const atlas = new IconAtlas();
  const types = [type("default", "d.png"), type("tank", "tank.png")];
  atlas.setTables(types, [def(0, 0), def(1, 1)]);
  atlas.add("tank.png", solid(4, 4, [255, 255, 255, 255]));
  atlas.setTables(types, [def(0, 0), def(1, 1), def(2, 1)]);
  assert.deepEqual([...atlas.cell], [-1, 0, 0]);
});

test("icon cells fill the atlas row by row", () => {
  assert.deepEqual(cellOrigin(0), [0, 0]);
  assert.deepEqual(cellOrigin(ATLAS_CELLS + 2), [2 * CELL, CELL]);
});

// A cell's pixels: opaque white in its left half, transparent black in its right.
function halfWhite(): Uint8Array {
  const pixels = new Uint8Array(CELL * CELL * 4);
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL / 2; x++) pixels.set([255, 255, 255, 255], (y * CELL + x) * 4);
  return pixels;
}

test("a cell has a level for every halving down to one pixel", () => {
  const levels = cellLevels(halfWhite());
  assert.equal(levels.length, ATLAS_LEVELS);
  assert.deepEqual(
    levels.map((l) => l.length / 4),
    [64 * 64, 32 * 32, 16 * 16, 8 * 8, 4 * 4, 2 * 2, 1],
  );
});

test("a level's pixel is the mean of four, its colour not darkened by transparency", () => {
  const last = cellLevels(halfWhite()).at(-1) as Uint8Array;
  assert.deepEqual([...last], [255, 255, 255, 128]);
});
