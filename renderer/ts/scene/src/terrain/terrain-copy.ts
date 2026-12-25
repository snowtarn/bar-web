// The renderer's copy of the heightmap, kept current from the render
// interface's terrain log (the heightmap region holds the current heights, the
// log names the rectangles rewritten). Each change is numbered (a revision), so
// that every consumer (a backend's height buffer and normals, the terrain's
// tiles) applies what changed since the revision it last saw, or everything
// when it fell further behind than the copy remembers.

/** Heightmap vertices x1..x2 by z1..z2, both ends included. */
export interface TerrainRect {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

/** Changes the copy remembers for consumers that fell behind. */
export const TERRAIN_HISTORY = 4096;

const NOTHING: readonly TerrainRect[] = [];

export class TerrainCopy {
  readonly heights: Float32Array;
  readonly width: number;
  readonly height: number;
  /** The terrain log's `written` as of the last copy. */
  read = 0;
  /** Changes applied so far. */
  revision = 0;
  private readonly history: TerrainRect[] = [];

  constructor(heights: Float32Array, width: number, height: number) {
    this.heights = heights;
    this.width = width;
    this.height = height;
  }

  /** The whole map as a rectangle. */
  get all(): TerrainRect {
    return { x1: 0, z1: 0, x2: this.width - 1, z2: this.height - 1 };
  }

  /** Records a rectangle whose heights were copied in. */
  changed(rect: TerrainRect): void {
    this.history.push(rect);
    if (this.history.length > TERRAIN_HISTORY) this.history.shift();
    this.revision++;
  }

  /** The rectangles changed after `revision`, oldest first; null: more than the copy remembers. */
  since(revision: number): readonly TerrainRect[] | null {
    const missed = this.revision - revision;
    if (missed === 0) return NOTHING;
    if (missed > this.history.length) return null;
    return this.history.slice(this.history.length - missed);
  }
}

/** `rect` grown by `by` vertices on every side, within a map of width by height vertices. */
export function grownRect(
  rect: TerrainRect,
  by: number,
  width: number,
  height: number,
): TerrainRect {
  return {
    x1: Math.max(0, rect.x1 - by),
    z1: Math.max(0, rect.z1 - by),
    x2: Math.min(width - 1, rect.x2 + by),
    z2: Math.min(height - 1, rect.z2 + by),
  };
}

/** The smallest rectangle holding all of `rects` (at least one). */
export function boundsOf(rects: readonly TerrainRect[]): TerrainRect {
  const out = { ...(rects[0] as TerrainRect) };
  for (const r of rects) {
    out.x1 = Math.min(out.x1, r.x1);
    out.z1 = Math.min(out.z1, r.z1);
    out.x2 = Math.max(out.x2, r.x2);
    out.z2 = Math.max(out.z2, r.z2);
  }
  return out;
}

const areaOf = (r: TerrainRect) => (r.x2 - r.x1 + 1) * (r.z2 - r.z1 + 1);

/** What to upload for `rects`: the ground around them all where they fill half of it or more. */
export function uploadsOf(rects: readonly TerrainRect[]): readonly TerrainRect[] {
  if (rects.length === 0) return rects;
  const bounds = boundsOf(rects);
  const changed = rects.reduce((sum, r) => sum + areaOf(r), 0);
  return changed * 2 >= areaOf(bounds) ? [bounds] : rects;
}
