import assert from "node:assert/strict";
import { test } from "node:test";
import {
  drawnSpots,
  findSpots,
  metalInfoOf,
  occupiedSpots,
  spotScale,
  spotsOf,
  spotValue,
} from "./metal-model.mjs";

// A metal map of 8 x 8 squares with `cells` ([x, z, byte]) set.
function metalMap(cells, width = 8, height = 8) {
  const map = new Uint8Array(width * height);
  for (const [x, z, byte] of cells) map[z * width + x] = byte;
  return { map, width, height };
}

const INFO = { maxMetal: 1, extractorRadius: 90 };

test("squares that touch, also diagonally, are one spot", () => {
  const spots = findSpots(
    metalMap([
      [2, 2, 100],
      [3, 3, 100],
      [6, 5, 50],
    ]),
    INFO,
  );
  assert.equal(spots.length, 2);
  assert.deepEqual([spots[0].x, spots[0].z, spots[0].worth], [48, 48, 200]);
});

test("the spot is in the middle of its extent", () => {
  const [spot] = findSpots(
    metalMap([
      [2, 2, 10],
      [3, 2, 10],
      [4, 2, 10],
    ]),
    INFO,
  );
  assert.deepEqual([spot.x, spot.z, spot.spanX, spot.spanZ], [56, 40, 32, 0]);
});

test("the map's edge squares carry no spot, as in BAR", () => {
  assert.equal(
    findSpots(
      metalMap([
        [0, 3, 255],
        [7, 3, 255],
      ]),
      INFO,
    ).length,
    0,
  );
});

test("a group larger than an extractor covers means a metal map: no spots", () => {
  const row = Array.from({ length: 6 }, (_, i) => [1 + i, 3, 10]);
  assert.deepEqual(findSpots(metalMap(row), { maxMetal: 1, extractorRadius: 10 }), []);
});

test("a metal map of a million squares has no spots, without overflowing the stack", () => {
  const size = 1000;
  const map = new Uint8Array(size * size).fill(10);
  assert.deepEqual(findSpots({ map, width: size, height: size }, INFO), []);
});

test("the worth is the bytes times the map's maxMetal", () => {
  const [spot] = findSpots(metalMap([[2, 2, 100]]), { maxMetal: 0.5, extractorRadius: 90 });
  assert.equal(spot.worth, 50);
});

test("the value is the worth in thousands to one decimal", () => {
  assert.equal(spotValue({ worth: 1640 }), "1.6");
  assert.equal(spotValue({ worth: 2000 }), "2.0");
});

test("the ring grows with the spot's extent", () => {
  assert.equal(spotScale({ spanX: 0, spanZ: 0 }), 0.77);
  assert.equal(spotScale({ spanX: 100, spanZ: 100 }), 1.77);
});

test("a spot with no metal, or too much, is not drawn", () => {
  const spots = [
    { x: 1, z: 1, spanX: 0, spanZ: 0, worth: 0 },
    { x: 2, z: 2, spanX: 0, spanZ: 0, worth: 2000 },
    { x: 3, z: 3, spanX: 0, spanZ: 0, worth: 20000 },
  ];
  const drawn = drawnSpots(spots, 100);
  assert.deepEqual(
    drawn.map((s) => s.text),
    ["2.0"],
  );
  assert.equal(drawn[0].radius, 100 * 1.2 * 0.77);
});

test("the map's numbers are read from mapinfo.lua, else the engine's defaults", () => {
  assert.deepEqual(metalInfoOf("\tmaxMetal        = 0.69,\n\textractorRadius = 90.0,"), {
    maxMetal: 0.69,
    extractorRadius: 90,
  });
  assert.deepEqual(metalInfoOf(null), { maxMetal: 0.02, extractorRadius: 500 });
});

test("the finder's spots are given with their span and worth, a metal map's with none", () => {
  const spot = { x: 100, z: 200, worth: 1500, minX: 90, maxX: 110, minZ: 180, maxZ: 230 };
  assert.deepEqual(spotsOf({ isMetalMap: false, spots: [spot] }), [
    { x: 100, z: 200, spanX: 20, spanZ: 50, worth: 1500 },
  ]);
  assert.deepEqual(spotsOf({ isMetalMap: true, spots: [spot] }), []);
});

test("a spot is occupied when an extractor stands within its ring", () => {
  const drawn = [
    { x: 100, z: 100, radius: 60 },
    { x: 500, z: 500, radius: 60 },
  ];
  assert.deepEqual(occupiedSpots(drawn, [{ x: 130, z: 120 }]), [true, false]);
  assert.deepEqual(occupiedSpots(drawn, []), [false, false]);
});
