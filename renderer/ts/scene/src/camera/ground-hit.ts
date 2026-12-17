// Where a ray from the camera meets the terrain: the first point along it that is not above the
// ground, as the engine's own trace finds the ground under the pointer (not where the ray meets a
// flat plane, which misses on every slope and hill).
import type { Heightmap } from "../frame/frame-uniforms.ts";
import { interpolatedHeight } from "../terrain/heights.ts";
import type { Ray, Vec3 } from "./camera-touch.ts";

/** The terrain a ray is traced against: its height at (x, z), the map's size in elmos and the
 * heights it spans (the ray is searched only where it is between them). */
export interface Terrain {
  heightAt(x: number, z: number): number;
  width: number;
  height: number;
  minHeight: number;
  maxHeight: number;
}

const STEP = 4; // elmos between samples along the ray: half a heightmap square
const MAX_STEPS = 8192;
const REFINE = 24; // halvings of the step that crossed the ground
const SLACK = 100; // elmos above and below the map's heights (deformed terrain)

/** The ground point [x, y, z] the ray first meets, or null when it meets none on the map. */
export function groundHit(ray: Ray, terrain: Terrain): Vec3 | null {
  const span = searchSpan(ray, terrain);
  if (!span) return null;
  const length = Math.hypot(...ray.dir);
  const step = STEP / length; // in the ray's own parameter
  const steps = Math.min(MAX_STEPS, Math.ceil((span[1] - span[0]) / step));
  let before = span[0];
  if (below(ray, terrain, before)) return surface(ray, terrain, before);
  for (let i = 1; i <= steps; i++) {
    const t = Math.min(span[1], span[0] + i * step);
    if (below(ray, terrain, t)) return surface(ray, terrain, crossing(ray, terrain, before, t));
    before = t;
  }
  return null;
}

// The ray's parameters [from, to] between the heights the terrain spans and over the map, or null.
function searchSpan({ origin, dir }: Ray, terrain: Terrain): [number, number] | null {
  let from = 0;
  let to = Number.POSITIVE_INFINITY;
  const limits: [number, number, number][] = [
    [0, 0, terrain.width],
    [1, terrain.minHeight - SLACK, terrain.maxHeight + SLACK],
    [2, 0, terrain.height],
  ];
  for (const [axis, low, high] of limits) {
    const o = origin[axis] as number;
    const d = dir[axis] as number;
    if (Math.abs(d) < 1e-9) {
      if (o < low || o > high) return null;
      continue;
    }
    const a = (low - o) / d;
    const b = (high - o) / d;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return from <= to && Number.isFinite(to) ? [from, to] : null;
}

function pointAt({ origin, dir }: Ray, t: number): Vec3 {
  return [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
}

function below(ray: Ray, terrain: Terrain, t: number): boolean {
  const [x, y, z] = pointAt(ray, t);
  return y <= terrain.heightAt(x, z);
}

// The parameter where the ray goes below the ground, between `above` and `under`.
function crossing(ray: Ray, terrain: Terrain, above: number, under: number): number {
  let [a, b] = [above, under];
  for (let i = 0; i < REFINE; i++) {
    const mid = (a + b) / 2;
    if (below(ray, terrain, mid)) b = mid;
    else a = mid;
  }
  return b;
}

// The ground point under the ray's point at t.
function surface(ray: Ray, terrain: Terrain, t: number): Vec3 {
  const [x, , z] = pointAt(ray, t);
  return [x, terrain.heightAt(x, z), z];
}

/** The terrain of a heightmap (heights between its vertices interpolated, as the ground is drawn
 * near enough) spanning heights minHeight..maxHeight. */
export function heightmapTerrain(map: Heightmap, minHeight: number, maxHeight: number): Terrain {
  const s = map.squareSize;
  return {
    heightAt: (x, z) => interpolatedHeight(map, x / s, z / s),
    width: (map.width - 1) * s,
    height: (map.height - 1) * s,
    minHeight,
    maxHeight,
  };
}
