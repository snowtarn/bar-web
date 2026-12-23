// How large a piece's texture is on it.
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
