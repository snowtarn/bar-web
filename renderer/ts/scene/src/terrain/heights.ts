// The ground's height between and at the heightmap's vertices.
import type { Heightmap } from "../frame/frame-uniforms.ts";

/** The ground's height at (x, z) in elmos: the nearest heightmap vertex, clamped to the map. */
export function heightAt(map: Heightmap, x: number, z: number): number {
  const i = Math.min(map.width - 1, Math.max(0, Math.round(x / map.squareSize)));
  const j = Math.min(map.height - 1, Math.max(0, Math.round(z / map.squareSize)));
  return map.heights[j * map.width + i] as number;
}

/** The height at (u, v) in heightmap vertices, bilinear between the four around it. */
export function interpolatedHeight(
  { heights, width, height }: Heightmap,
  u: number,
  v: number,
): number {
  const i = Math.min(width - 2, Math.max(0, Math.floor(u)));
  const j = Math.min(height - 2, Math.max(0, Math.floor(v)));
  const fu = Math.min(1, Math.max(0, u - i));
  const fv = Math.min(1, Math.max(0, v - j));
  const at = (di: number, dj: number) => heights[(j + dj) * width + i + di] as number;
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fu;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * fu;
  return top + (bottom - top) * fv;
}
