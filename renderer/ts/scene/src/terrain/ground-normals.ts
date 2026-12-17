// The ground's normals at the heightmap's own resolution, as the engine's
// shading texture holds them (SMFShadingTextureFragProg's CalcFragmentNormal).
// Both backends keep them in a two-channel signed texture (x and z; y is the
// rest of the unit length) filtered between vertices, so the ground is lit by
// its full relief whatever its grid's step.
//
// The engine sums the cross products of the vectors from a vertex to its eight
// neighbours, each with the next. That sum is (s Gx, 8 s², s Gz) for squares
// of s elmos, where Gx and Gz are the Sobel differences of the neighbours'
// heights, so it is computed in that form; beyond the map's edge the edge's
// heights are taken.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { TerrainRect } from "./terrain-copy.ts";

/** A unit normal's x and z as signed bytes (rg8snorm), two per heightmap vertex, row by row. */
export function groundNormals(map: Heightmap): Int8Array {
  return groundNormalsIn(map, { x1: 0, z1: 0, x2: map.width - 1, z2: map.height - 1 });
}

/** The normals of the vertices of `r` alone, as groundNormals has them, row by row. */
export function groundNormalsIn(map: Heightmap, r: TerrainRect): Int8Array {
  const across = r.x2 - r.x1 + 1;
  const out = new Int8Array(across * (r.z2 - r.z1 + 1) * 2);
  const up = 8 * map.squareSize;
  for (let z = r.z1; z <= r.z2; z++)
    for (let x = r.x1; x <= r.x2; x++) {
      const at = ((z - r.z1) * across + (x - r.x1)) * 2;
      const gx = sobelX(map, x, z);
      const gz = sobelZ(map, x, z);
      const length = Math.sqrt(gx * gx + up * up + gz * gz);
      out[at] = Math.round((gx / length) * 127);
      out[at + 1] = Math.round((gz / length) * 127);
    }
  return out;
}

// The left column's heights less the right column's, the middle row twice.
function sobelX(map: Heightmap, x: number, z: number): number {
  const left = h(map, x - 1, z - 1) + 2 * h(map, x - 1, z) + h(map, x - 1, z + 1);
  const right = h(map, x + 1, z - 1) + 2 * h(map, x + 1, z) + h(map, x + 1, z + 1);
  return left - right;
}

// The near row's heights less the far row's, the middle column twice.
function sobelZ(map: Heightmap, x: number, z: number): number {
  const near = h(map, x - 1, z - 1) + 2 * h(map, x, z - 1) + h(map, x + 1, z - 1);
  const far = h(map, x - 1, z + 1) + 2 * h(map, x, z + 1) + h(map, x + 1, z + 1);
  return near - far;
}

// The height at vertex (x, z), clamped to the map.
function h(map: Heightmap, x: number, z: number): number {
  const cx = Math.min(Math.max(x, 0), map.width - 1);
  const cz = Math.min(Math.max(z, 0), map.height - 1);
  return map.heights[cz * map.width + cx] as number;
}
