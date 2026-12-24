// The texels of the picture of where the ground's matters lie (each backend's ground-matter-map.ts)
// that follow a change of the ground's shape.
import type { TerrainRect } from "./terrain-copy.ts";

const MOST_TEXELS = 1024; // along a side

export interface Size {
  width: number;
  height: number;
}

/** Texels of the picture: the first along x and z, and how many. */
export type Part = [x: number, z: number, width: number, height: number];

/** The picture's size: a texel for each square of the map, up to a limit. */
export function matterMapSize({ width, height }: Size): Size {
  return { width: Math.min(width - 1, MOST_TEXELS), height: Math.min(height - 1, MOST_TEXELS) };
}

/** The texels that read the normals of the vertices in `rect` and around it. */
export function matterPart(rect: TerrainRect, map: Size, texels: Size): Part {
  const [x, across] = along(rect.x1, rect.x2, texels.width / (map.width - 1), texels.width);
  const [z, down] = along(rect.z1, rect.z2, texels.height / (map.height - 1), texels.height);
  return [x, z, across, down];
}

function along(from: number, to: number, perSquare: number, texels: number): [number, number] {
  const first = Math.max(0, Math.floor((from - 2) * perSquare));
  const end = Math.min(texels, Math.ceil((to + 2) * perSquare));
  return [first, end - first];
}
