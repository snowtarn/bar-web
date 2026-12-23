import assert from "node:assert/strict";
import { test } from "node:test";
import {
  encodeTerrainChunk,
  TERRAIN_STEPS,
  type TerrainBase,
  type TerrainFrame,
  type TerrainPatch,
  TerrainState,
  terrainChunkReader,
} from "./terrain-track.ts";

const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;
const float = (word: number) => new Float32Array(Uint32Array.of(word).buffer)[0] as number;

// A 70 x 40 map (three tiles across, two down, the last ones cut) sloping along x.
function base(): TerrainBase {
  const width = 70;
  const height = 40;
  const heights = new Uint32Array(width * height);
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) heights[z * width + x] = bits(x * 1.5);
  return { heights, width, height };
}

// A crater: the rectangle's heights lowered by `depth` from the heights in `b`.
function crater(
  b: TerrainBase,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  depth: number,
): TerrainPatch {
  const heights = new Uint32Array((x2 - x1 + 1) * (z2 - z1 + 1));
  let i = 0;
  for (let z = z1; z <= z2; z++)
    for (let x = x1; x <= x2; x++)
      heights[i++] = bits(float(b.heights[z * b.width + x] as number) - depth);
  return { x1, z1, x2, z2, heights };
}

const heightsOf = (p: TerrainPatch) => [...p.heights].map(float);

test("a chunk whose ground is the base and changes nothing has no file", () => {
  const state = new TerrainState(base(), false);
  assert.equal(encodeTerrainChunk(state, 0, 240, [], false), null);
});

test("a lossless file gives back each frame's rectangles exactly, in order", () => {
  const b = base();
  const frames: TerrainFrame[] = [
    { frame: 5, patches: [crater(b, 3, 4, 6, 5, 1.234567)] },
    { frame: 9, patches: [crater(b, 60, 30, 69, 39, 0.5), crater(b, 0, 0, 0, 0, 7)] },
  ];
  const bytes = encodeTerrainChunk(new TerrainState(b, false), 0, 240, frames, false) as Uint8Array;
  const reader = terrainChunkReader(bytes, b);
  assert.deepEqual(reader.state.tiles(-1).patches, []);
  const read = Array.from({ length: 240 }, () => reader.next()).filter((f) => f.patches.length > 0);
  assert.deepEqual(read, frames);
});

test("a quantised file gives heights in 1/TERRAIN_STEPS elmo", () => {
  const b = base();
  const frames: TerrainFrame[] = [{ frame: 0, patches: [crater(b, 1, 1, 1, 1, 0.01)] }];
  const bytes = encodeTerrainChunk(new TerrainState(b, true), 0, 1, frames, true) as Uint8Array;
  const [height] = heightsOf(terrainChunkReader(bytes, b).next().patches[0] as TerrainPatch);
  assert.equal(height, Math.round((1.5 - 0.01) * TERRAIN_STEPS) / TERRAIN_STEPS);
});

test("a later chunk starts with the tiles that differ from the base, with their heights", () => {
  const b = base();
  const state = new TerrainState(b, false);
  encodeTerrainChunk(state, 0, 240, [{ frame: 3, patches: [crater(b, 33, 2, 34, 2, 4)] }], false);
  const bytes = encodeTerrainChunk(state, 240, 240, [], false) as Uint8Array;
  const start = terrainChunkReader(bytes, b).state.tiles(239);
  assert.deepEqual(
    start.patches.map(({ x1, z1, x2, z2 }) => ({ x1, z1, x2, z2 })),
    [{ x1: 32, z1: 0, x2: 63, z2: 31 }],
  );
  const tile = heightsOf(start.patches[0] as TerrainPatch);
  assert.equal(tile[2 * 32 + 1], 33 * 1.5 - 4); // (33, 2)
  assert.equal(tile[0], 32 * 1.5); // (32, 0): unchanged
});

test("the reader's state is the ground after the frames it read", () => {
  const b = base();
  const frames: TerrainFrame[] = [{ frame: 1, patches: [crater(b, 10, 10, 11, 11, 2)] }];
  const bytes = encodeTerrainChunk(new TerrainState(b, false), 0, 3, frames, false) as Uint8Array;
  const reader = terrainChunkReader(bytes, b);
  reader.next();
  assert.deepEqual(reader.state.tiles(0).patches, []);
  reader.next();
  assert.deepEqual(
    reader.state.tiles(1).patches.map(({ x1, z1 }) => [x1, z1]),
    [[0, 0]],
  );
});
