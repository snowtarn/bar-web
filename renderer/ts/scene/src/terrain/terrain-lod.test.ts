import assert from "node:assert/strict";
import { test } from "node:test";
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { frustumPlanes } from "../units/unit-batches.ts";
import { TILE_CELLS, TILE_LEVELS, TILE_WORDS } from "./terrain.ts";
import { boxDistance, boxInView, coarsestWithin, TerrainLod } from "./terrain-lod.ts";
import { neighbourWord } from "./terrain-patch.ts";
import { TerrainTiles } from "./terrain-tiles.ts";

const SQUARE = 8;
const TILES = 4; // a side
const SIZE = TILES * TILE_CELLS + 1; // vertices a side
const SIDE = (SIZE - 1) * SQUARE; // elmos a side
const HEIGHT = 720; // pixels
const FOV = Math.PI / 4;
const PIXELS_PER_UNIT = HEIGHT / 2 / Math.tan(FOV / 2);

// A flat map with every other vertex of the tiles `rough` lifted by 4 (an error of 4 at step 2 and up).
function heightmap(rough: (tx: number, tz: number) => boolean): Heightmap {
  const heights = new Float32Array(SIZE * SIZE);
  for (let z = 0; z < SIZE; z++)
    for (let x = 0; x < SIZE; x++) {
      const inside = x % TILE_CELLS !== 0 && z % TILE_CELLS !== 0;
      const tile = rough(Math.floor(x / TILE_CELLS), Math.floor(z / TILE_CELLS));
      heights[z * SIZE + x] = inside && tile && (x + z) % 2 === 1 ? 4 : 0;
    }
  return { heights, width: SIZE, height: SIZE, squareSize: SQUARE };
}

interface Camera {
  viewProjection: Float32Array;
  eye: Float32Array;
}

function camera(eye: number[], target: number[]): Camera {
  const view = lookAt(
    mat4(),
    Float32Array.from(eye),
    Float32Array.from(target),
    Float32Array.of(0, 1, 0),
  );
  const projection = perspective(mat4(), FOV, 16 / 9, 1, 100_000);
  return { viewProjection: multiply(mat4(), projection, view), eye: Float32Array.from(eye) };
}

// The whole map from high above its middle.
const ABOVE = camera([SIDE / 2, 6000, SIDE / 2 + 1], [SIDE / 2, 0, SIDE / 2]);

function chosen(map: Heightmap, cam: Camera, budget?: number): TerrainLod {
  const lod = new TerrainLod(new TerrainTiles(map), SQUARE);
  if (budget !== undefined) lod.budget = budget;
  lod.choose(cam.viewProjection, cam.eye, PIXELS_PER_UNIT);
  return lod;
}

// The steps of the tiles drawn, by tile, row by row (0: not drawn).
function stepsDrawn(lod: TerrainLod): number[] {
  const steps = new Array(TILES * TILES).fill(0);
  for (let k = 0; k < lod.count; k++) {
    const w = lod.words.subarray(k * TILE_WORDS, (k + 1) * TILE_WORDS);
    steps[((w[1] as number) / TILE_CELLS) * TILES + (w[0] as number) / TILE_CELLS] = w[2];
  }
  return steps;
}

test("flat ground is drawn at the coarsest level: a cell per tile", () => {
  const lod = chosen(
    heightmap(() => false),
    ABOVE,
  );
  assert.deepEqual(stepsDrawn(lod), new Array(16).fill(64));
  assert.equal(lod.cells, 16);
});

test("rough ground near the camera is drawn at every heightmap vertex", () => {
  const near = camera([100, 60, 100], [300, 0, 300]);
  const lod = chosen(
    heightmap(() => true),
    near,
  );
  assert.equal(stepsDrawn(lod)[0], 1);
});

test("the same ground far away is drawn coarser", () => {
  const lod = chosen(
    heightmap(() => true),
    ABOVE,
  );
  // 6,000 elmos away an error of 4 is 0.6 pixels: within the tolerance
  assert.deepEqual(stepsDrawn(lod), new Array(16).fill(64));
});

test("tiles outside the view are not drawn", () => {
  // looking at the first tile from above its middle, at a narrow angle
  const lod = chosen(
    heightmap(() => false),
    camera([256, 300, 257], [256, 0, 256]),
  );
  assert.deepEqual(stepsDrawn(lod), [64, ...new Array(15).fill(0)]);
});

test("over the budget, the smallest tolerance whose tiles in view fit is found", () => {
  const near = camera([100, 60, 100], [1000, 0, 1000]);
  const free = chosen(
    heightmap(() => true),
    near,
  );
  const budget = Math.floor(free.cells / 2);
  const tight = chosen(
    heightmap(() => true),
    near,
    budget,
  );
  assert.ok(tight.cells <= budget);
  assert.ok(tight.tolerance > free.tolerance);
  // a little less would not fit
  const less = new TerrainLod(new TerrainTiles(heightmap(() => true)), SQUARE);
  less.budget = budget;
  less.choose(near.viewProjection, near.eye, PIXELS_PER_UNIT * 1.03);
  assert.ok(less.tolerance > tight.tolerance);
});

test("the tiles drawn are grouped by level, with their neighbours' steps", () => {
  const near = camera([100, 60, 100], [300, 0, 300]);
  const lod = chosen(
    heightmap((tx, tz) => tx === 0 && tz === 0),
    near,
  );
  const levels = Array.from({ length: lod.count }, (_, k) =>
    Math.log2(lod.words[k * TILE_WORDS + 2] as number),
  );
  assert.deepEqual(
    levels,
    [...levels].sort((a, b) => a - b),
  );
  assert.equal(lod.first[0], 0);
  assert.equal(lod.counts[0], 1);
  assert.equal(
    lod.counts.reduce((a, b) => a + b, 0),
    lod.count,
  );
  // the rough corner tile: step 1, no neighbour on -x and -z, flat (64) ones on +x and +z
  assert.deepEqual([...lod.words.subarray(0, TILE_WORDS)], [0, 0, 1, neighbourWord(0, 64, 0, 64)]);
});

test("choosing allocates nothing", () => {
  const lod = new TerrainLod(new TerrainTiles(heightmap(() => true)), SQUARE);
  const cam = camera([100, 60, 100], [1000, 0, 1000]);
  const bytes = bytesPerCall(
    () => lod.choose(cam.viewProjection, cam.eye, PIXELS_PER_UNIT),
    200_000,
  );
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes a choice`);
});

test("a level is good enough when its error on screen is within the tolerance", () => {
  const errors = Float32Array.of(0, 0.5, 1, 2, 4, 8, 16);
  assert.equal(coarsestWithin(errors, 0, 1, 2), 3);
  assert.equal(coarsestWithin(errors, 0, 0.1, 2), 6);
  assert.equal(coarsestWithin(errors, 0, 100, 2), 0);
  assert.equal(errors.length, TILE_LEVELS);
});

test("a box's distance is to its nearest point, 0 inside", () => {
  const box = Float64Array.of(0, 0, 0, 10, 10, 10);
  assert.equal(boxDistance(Float32Array.of(5, 5, 5), box), 0);
  assert.equal(boxDistance(Float32Array.of(13, 14, 5), box), 5);
});

test("a box is in view unless it is wholly outside a plane", () => {
  const planes = frustumPlanes(camera([0, 0, 100], [0, 0, 0]).viewProjection, new Float32Array(24));
  const inView = (box: number[]) => boxInView(planes, Float64Array.from(box));
  assert.ok(inView([-1, -1, -1, 1, 1, 1]));
  assert.ok(inView([-1000, -1, -1, 1000, 1, 1])); // larger than the view
  assert.ok(!inView([500, -1, -1, 600, 1, 1])); // to the right
  assert.ok(!inView([-1, -1, 200, 1, 1, 300])); // behind the camera
});
