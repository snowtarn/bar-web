import assert from "node:assert/strict";
import test from "node:test";
import type { Frame, TerrainRect } from "../../../scene/dist/index.js";
import { TerrainHeightsGpu } from "./terrain-heights.ts";

const SIZE = 65; // vertices along each side of the map

Object.assign(globalThis, {
  GPUBufferUsage: { STORAGE: 1, COPY_DST: 2 },
  GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_DST: 2 },
});

// The heights on the GPU of a flat map, which then changes to 1, 2, 3 … in `rects`.
function upload(rects: TerrainRect[]) {
  const heights = new Float32Array(SIZE * SIZE);
  const onGpu = new Float32Array(SIZE * SIZE);
  const writes = { heights: 0, normals: 0 };
  const queue = {
    writeBuffer(_: unknown, at: number, data: Float32Array, from: number, count: number) {
      onGpu.set(data.subarray(from, from + count), at / 4);
      writes.heights++;
    },
    writeTexture: () => writes.normals++,
  };
  const device = { queue, createBuffer: () => ({}), createTexture: () => ({}) };
  const heightmap = { heights, width: SIZE, height: SIZE, squareSize: 8 };
  const terrain = { revision: 0, since: () => rects };
  const frame = { heightmap, terrain } as unknown as Frame;
  const gpu = new TerrainHeightsGpu(device as unknown as GPUDevice, frame);
  Object.assign(writes, { heights: 0, normals: 0 });
  rects.forEach((r, i) => {
    for (let z = r.z1; z <= r.z2; z++) heights.fill(i + 1, z * SIZE + r.x1, z * SIZE + r.x2 + 1);
  });
  terrain.revision = 1;
  assert.equal(gpu.update(frame.terrain), rects);
  assert.deepEqual(onGpu, heights);
  return writes;
}

const square = (x: number, z: number, side: number): TerrainRect => ({
  x1: x,
  z1: z,
  x2: x + side - 1,
  z2: z + side - 1,
});

test("a small change writes its rows and its normals", () => {
  assert.deepEqual(upload([square(3, 5, 4)]), { heights: 4, normals: 1 });
});

test("small changes far apart are written each for itself", () => {
  assert.deepEqual(upload([square(0, 0, 4), square(60, 60, 4)]), { heights: 8, normals: 2 });
});

test("changes that fill most of the ground go in one write", () => {
  const tiles = [0, 16, 32, 48].flatMap((z) => [0, 16, 32, 48].map((x) => square(x, z, 16)));
  assert.deepEqual(upload(tiles), { heights: 1, normals: 1 });
});
