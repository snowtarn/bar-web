import assert from "node:assert/strict";
import { test } from "node:test";
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { groundNormals, groundNormalsIn } from "./ground-normals.ts";

// A width x height heightmap of 8-elmo squares whose height at (x, z) is f(x, z).
function heightmap(width: number, height: number, f: (x: number, z: number) => number): Heightmap {
  const heights = new Float32Array(width * height);
  for (let z = 0; z < height; z++) for (let x = 0; x < width; x++) heights[z * width + x] = f(x, z);
  return { heights, width, height, squareSize: 8 };
}

// The normal's x and z at vertex (x, z), back from bytes to -1..1.
function normalAt(map: Heightmap, x: number, z: number): [number, number] {
  const bytes = groundNormals(map);
  const at = (z * map.width + x) * 2;
  return [(bytes[at] as number) / 127, (bytes[at + 1] as number) / 127];
}

test("flat ground points straight up", () => {
  assert.deepEqual(
    normalAt(
      heightmap(3, 3, () => 50),
      1,
      1,
    ),
    [0, 0],
  );
});

test("ground rising towards +x leans towards -x", () => {
  // 8 elmos up per 8-elmo square: 45 degrees, so x is -sin 45
  const [x, z] = normalAt(
    heightmap(3, 3, (x) => 8 * x),
    1,
    1,
  );
  assert.ok(Math.abs(x + Math.SQRT1_2) < 0.01, `x ${x}`);
  assert.equal(z, 0);
});

test("ground rising towards +z leans towards -z", () => {
  const [x, z] = normalAt(
    heightmap(3, 3, (_, z) => 2 * z),
    1,
    1,
  );
  assert.equal(x, 0);
  assert.ok(z < -0.2 && z > -0.3, `z ${z}`);
});

test("a vertex on the map's edge takes its missing neighbours from the edge", () => {
  const [x, z] = normalAt(
    heightmap(3, 3, (x) => 8 * x),
    0,
    0,
  );
  assert.ok(x < -0.4, `x ${x}`);
  assert.ok(Math.abs(z) < 0.01, `z ${z}`);
});

// The engine's own sum (SMFShadingTextureFragProg's CalcFragmentNormal) at an inner vertex.
function engineNormal(map: Heightmap, x: number, z: number): [number, number] {
  const ring = [
    [1, 1],
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ] as const;
  const h = (i: number, k: number) => map.heights[k * map.width + i] as number;
  const v = ([dx, dz]: readonly [number, number]) => [dx * 8, h(x + dx, z + dz) - h(x, z), dz * 8];
  const n = [0, 0, 0];
  ring.forEach((d, i) => {
    const [a, b] = [v(d), v(ring[(i + 1) % 8] as readonly [number, number])] as number[][];
    n[0] += a[1] * b[2] - a[2] * b[1];
    n[1] += a[2] * b[0] - a[0] * b[2];
    n[2] += a[0] * b[1] - a[1] * b[0];
  });
  const length = Math.hypot(n[0], n[1], n[2]);
  return [Math.round((n[0] / length) * 127) / 127, Math.round((n[2] / length) * 127) / 127];
}

test("the normals are the engine's sum of cross products around each vertex", () => {
  const map = heightmap(5, 5, (x, z) => Math.sin(x * 1.7 + z * 0.4) * 9 + ((x * 7 + z * 3) % 5));
  for (const [x, z] of [
    [1, 1],
    [2, 3],
    [3, 2],
  ] as const)
    assert.deepEqual(normalAt(map, x, z), engineNormal(map, x, z));
});

test("a rectangle's normals are those of the whole map's vertices in it", () => {
  const width = 5;
  const height = 4;
  const heights = Float32Array.from({ length: width * height }, (_, i) => (i * 7) % 11);
  const map: Heightmap = { heights, width, height, squareSize: 8 };
  const all = groundNormals(map);
  const part = groundNormalsIn(map, { x1: 1, z1: 2, x2: 3, z2: 3 });
  const expected = [2, 3].flatMap((z) => [
    ...all.subarray((z * width + 1) * 2, (z * width + 4) * 2),
  ]);
  assert.deepEqual([...part], expected);
});
