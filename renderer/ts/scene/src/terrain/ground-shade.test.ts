import assert from "node:assert/strict";
import { test } from "node:test";
import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { Direction } from "../frame/shadow-view.ts";
import { GroundShade, SHADE_STEP } from "./ground-shade.ts";
import { TerrainCopy, type TerrainRect } from "./terrain-copy.ts";

const SIDE = 65;
const POINT = 8 * SHADE_STEP; // elmos between the grid's points
const LOW_SUN: Direction = [0.8, 0.6, 0]; // in the east: the light falls 3 elmos over 4

// Flat ground with a wall 100 elmos high along x or z.
function ground(wall: { x?: number; z?: number } = {}) {
  const heights = new Float32Array(SIDE * SIDE);
  const map: Heightmap = { heights, width: SIDE, height: SIDE, squareSize: 8 };
  const terrain = new TerrainCopy(heights, SIDE, SIDE);
  for (let z = 0; z < SIDE; z++)
    for (let x = 0; x < SIDE; x++) if (x === wall.x || z === wall.z) heights[z * SIDE + x] = 100;
  return { map, terrain };
}

// How high the shade is over the ground's point (x, z), in points of the grid.
const topAt = (shade: GroundShade, x: number, z: number) =>
  shade.tops[z * shade.width + x] as number;

function raise(terrain: TerrainCopy, rect: TerrainRect, height: number): void {
  for (let z = rect.z1; z <= rect.z2; z++)
    terrain.heights.fill(height, z * SIDE + rect.x1, z * SIDE + rect.x2 + 1);
  terrain.changed(rect);
}

test("flat ground has no shade", () => {
  const { map, terrain } = ground();
  const shade = new GroundShade(map, terrain, LOW_SUN);
  assert.ok(shade.tops.every((top) => top < 0));
});

test("a wall's shade falls away from the sun, lower the further it is", () => {
  const { map, terrain } = ground({ x: 40 });
  const shade = new GroundShade(map, terrain, LOW_SUN);
  const wall = 40 / SHADE_STEP;
  for (const points of [1, 4, 8])
    assert.ok(Math.abs(topAt(shade, wall - points, 9) - (100 - points * POINT * 0.75)) < 0.01);
  assert.ok(topAt(shade, wall - 9, 9) < 0, "past the shade's end");
  assert.ok(topAt(shade, wall + 1, 9) < 0, "on the sun's side");
});

test("the shade follows a sun in any quarter", () => {
  const { map, terrain } = ground({ z: 32 });
  const behind = (z: number) => topAt(new GroundShade(map, terrain, [0.1, 0.6, z]), 9, 16 - z);
  assert.ok(behind(1) > 0);
  assert.ok(behind(-1) > 0);
});

test("a sun overhead leaves no shade", () => {
  const { map, terrain } = ground({ x: 40 });
  const shade = new GroundShade(map, terrain, [0, 1, 0]);
  assert.ok(shade.tops.every((top) => top < 0));
});

for (const sun of [LOW_SUN, [-0.5, 0.4, 0.7], [0.3, 0.4, -0.8]] as const)
  test(`deformed ground is swept to the same shade as from nothing, sun ${sun}`, () => {
    const { map, terrain } = ground({ x: 40 });
    const shade = new GroundShade(map, terrain, sun);
    raise(terrain, { x1: 21, z1: 17, x2: 31, z2: 30 }, 60);
    raise(terrain, { x1: 36, z1: 20, x2: 44, z2: 28 }, 5); // a gap in the wall
    shade.update(terrain);
    const fresh = new GroundShade(map, terrain, sun);
    assert.ok(shade.tops.every((top, i) => Math.abs(top - (fresh.tops[i] as number)) < 0.1));
  });

test("only what the change shades is swept again", () => {
  const { map, terrain } = ground();
  const shade = new GroundShade(map, terrain, LOW_SUN);
  raise(terrain, { x1: 40, z1: 20, x2: 42, z2: 24 }, 12);
  const [swept] = shade.update(terrain);
  assert.deepEqual(swept, { x1: 18, z1: 10, x2: 21, z2: 12 });
  assert.deepEqual(shade.update(terrain), []);
});
