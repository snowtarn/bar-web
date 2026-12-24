// Triangles a model has twice: the same three corners of the same piece, seen from the same side.
// Only one of them can be seen, and merging would treat them as two surfaces.
import type { LevelMesh } from "../../../renderer/ts/assets/src/level-file.ts";
import { LEVEL_VERTEX_WORDS } from "../../../renderer/ts/assets/src/level-file.ts";

// Corners this close (elmos) are the same: two copies are not always rounded alike.
const SAME = 0.001;

/** The indices without the later one of each such pair: the first is what is drawn today. */
export function withoutDoubles({ vertices, indices }: LevelMesh): Uint32Array {
  const words = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const corner = (index: number) => {
    const at = index * LEVEL_VERTEX_WORDS;
    const place = vertices.subarray(at, at + 3).map((along) => Math.round(along / SAME));
    return `${place.join()},${words[at + LEVEL_VERTEX_WORDS - 1]}`;
  };
  const seen = new Set<string>();
  const kept: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const triangle = [...indices.subarray(t, t + 3)];
    const key = turnedAlike(triangle.map(corner)).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(...triangle);
  }
  return Uint32Array.from(kept);
}

// The corners from the lowest on, in the same order around: which one is first does not matter.
function turnedAlike(corners: string[]): string[] {
  const first = corners.indexOf([...corners].sort()[0] as string);
  return [...corners.slice(first), ...corners.slice(0, first)];
}
