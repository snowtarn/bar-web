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
  const { heights, width, height } = map;
  const out = new Int8Array((r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1) * 2);
  const up = 8 * map.squareSize;
  const h = (at: number) => heights[at] as number;
  let at = 0;
  for (let z = r.z1; z <= r.z2; z++) {
    // the rows before, at and after z (and below the columns beside x), kept within the map
    const near = Math.max(z - 1, 0) * width;
    const row = z * width;
    const far = Math.min(z + 1, height - 1) * width;
    for (let x = r.x1; x <= r.x2; x++) {
      const left = Math.max(x - 1, 0);
      const right = Math.min(x + 1, width - 1);
      // Sobel: the left column's heights less the right column's, the near row's less the far row's
      const gx =
        h(near + left) +
        2 * h(row + left) +
        h(far + left) -
        (h(near + right) + 2 * h(row + right) + h(far + right));
      const gz =
        h(near + left) +
        2 * h(near + x) +
        h(near + right) -
        (h(far + left) + 2 * h(far + x) + h(far + right));
      const length = Math.sqrt(gx * gx + up * up + gz * gz);
      out[at++] = Math.round((gx / length) * 127);
      out[at++] = Math.round((gz / length) * 127);
    }
  }
  return out;
}
