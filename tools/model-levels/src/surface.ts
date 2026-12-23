// What the simplifier has to know of a piece's texture.
import type { Piece } from "./make-levels.ts";

type Point = readonly [number, number, number];

/** How many elmos of the piece's surface one unit of texture coordinates covers, on average. */
export function elmosPerUv({ indices, positions, attributes }: Piece): number {
  let surface = 0;
  let texture = 0;
  const place = (i: number): Point => pointAt(positions, i * 3);
  const uv = (i: number): Point => [
    attributes[i * 5 + 3] as number,
    attributes[i * 5 + 4] as number,
    0,
  ];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]] as [number, number, number];
    surface += doubleArea(place(a), place(b), place(c));
    texture += doubleArea(uv(a), uv(b), uv(c));
  }
  return texture > 0 ? Math.sqrt(surface / texture) : 0;
}

const PROTECTED = 2; // meshopt_SimplifyVertex_Protect

/**
 * Per vertex, PROTECTED on the texture's seams (vertices at one place with other texture
 * coordinates): there edges are merged along the seam only. Hard edges, where only the normals
 * differ, are not kept as such.
 */
export function seamVertices({ positions, attributes }: Piece): Uint8Array {
  const count = positions.length / 3;
  const first = new Map<string, number>(); // by place: the first vertex there
  const flags = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const place = pointAt(positions, i * 3).join();
    const other = first.get(place);
    if (other === undefined) first.set(place, i);
    else if (!sameTexture(attributes, i, other)) flags[i] = flags[other] = PROTECTED;
  }
  return flags;
}

// Within a quarter of a texel of a 4096 texture.
function sameTexture(attributes: Float32Array, a: number, b: number): boolean {
  return [3, 4].every(
    (k) =>
      Math.abs((attributes[a * 5 + k] as number) - (attributes[b * 5 + k] as number)) < 1 / 16384,
  );
}

const pointAt = (values: Float32Array, at: number): Point => [
  values[at] as number,
  values[at + 1] as number,
  values[at + 2] as number,
];

function doubleArea(a: Point, b: Point, c: Point): number {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}
