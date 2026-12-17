import assert from "node:assert/strict";
import { test } from "node:test";
import type { Ray } from "./camera-touch.ts";
import { groundHit, heightmapTerrain, type Terrain } from "./ground-hit.ts";

const MAP = { width: 4000, height: 4000 };

function terrain(heightAt: (x: number, z: number) => number, min = 0, max = 500): Terrain {
  return { heightAt, ...MAP, minHeight: min, maxHeight: max };
}

const flat = (y: number) => terrain(() => y, y, y);

// A ray from (x, y, z) toward (tx, ty, tz).
function ray(from: number[], to: number[]): Ray {
  return {
    origin: [from[0] ?? 0, from[1] ?? 0, from[2] ?? 0],
    dir: [
      (to[0] ?? 0) - (from[0] ?? 0),
      (to[1] ?? 0) - (from[1] ?? 0),
      (to[2] ?? 0) - (from[2] ?? 0),
    ],
  };
}

function near(actual: number[] | null, expected: number[], within = 0.5): void {
  assert.ok(actual, "a hit");
  for (let i = 0; i < 3; i++)
    assert.ok(
      Math.abs((actual[i] ?? 0) - (expected[i] ?? 0)) <= within,
      `${actual} vs ${expected}`,
    );
}

test("on flat ground the hit is where the ray meets the ground's plane", () => {
  near(groundHit(ray([1000, 1000, 1000], [2000, 100, 1500]), flat(100)), [2000, 100, 1500]);
});

test("a hill in front of the point looked at takes the hit", () => {
  // a ridge 300 high between x = 1400 and 1600, flat 0 elsewhere
  const ridge = terrain((x) => (x >= 1400 && x <= 1600 ? 300 : 0));
  // the ray falls 0.6 per elmo: it is at 300 over x = 1500, on the ridge (the plane: x = 2000)
  const hit = groundHit(ray([1000, 600, 2000], [2000, 0, 2000]), ridge);
  near(hit, [1500, 300, 2000], 1);
});

test("on a slope the hit is on the slope, not on the plane through its foot", () => {
  const slope = terrain((x) => x / 4); // rises 1 in 4 toward +x
  const hit = groundHit(ray([0, 2000, 2000], [3000, 0, 2000]), slope);
  // the ray y = 2000 - 2x/3 meets y = x/4 at x = 2000 * 12 / 11
  near(hit, [24000 / 11, 6000 / 11, 2000], 1);
});

test("a ray that leaves the map or looks up meets nothing", () => {
  assert.equal(groundHit(ray([1000, 1000, 1000], [9000, 900, 1000]), flat(0)), null);
  assert.equal(groundHit(ray([1000, 1000, 1000], [1200, 1200, 1000]), flat(0)), null);
});

test("a heightmap's terrain is interpolated between its vertices", () => {
  // 3 by 2 vertices 8 elmos apart: heights 0, 8, 16 on both rows
  const heights = new Float32Array([0, 8, 16, 0, 8, 16]);
  const t = heightmapTerrain({ heights, width: 3, height: 2, squareSize: 8 }, 0, 16);
  assert.deepEqual([t.width, t.height], [16, 8]);
  assert.equal(t.heightAt(4, 4), 4);
  assert.equal(t.heightAt(12, 0), 12);
  assert.equal(t.heightAt(16, 8), 16); // the far corner
  assert.equal(t.heightAt(-50, 3), 0); // off the map: its edge
});
