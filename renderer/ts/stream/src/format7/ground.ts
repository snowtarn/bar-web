// The ground of a chunk: the tiles that differ from the map's heights in its world file, those
// that differ from that at its own start, and the rectangles rewritten in its frames. Heights are whole
// numbers of the terrain track's step, stored as what is added to the height before.
import {
  type Rect,
  type TerrainBase,
  type TerrainFrame,
  type TerrainReader,
  TerrainState,
  tileOf,
  verticesOf,
} from "../tracks/terrain-track.ts";
import type { ColumnReader } from "./columns.ts";
import { startsOf } from "./records.ts";

function checkRect({ x1, z1, x2, z2 }: Rect, { width, height }: TerrainState): void {
  if (x1 <= x2 && z1 <= z2 && x2 < width && z2 < height) return;
  throw new Error(`ground (${x1}, ${z1}) to (${x2}, ${z2}) on a map of ${width} x ${height}`);
}

/** Rectangles and what is added to their vertices, read one after the other. */
class Heights {
  private readonly added: Int32Array;
  private at = 0;

  constructor(added: Int32Array) {
    this.added = added;
  }

  addTo(state: TerrainState, r: Rect): void {
    checkRect(r, state);
    if (this.at + verticesOf(r) > this.added.length) throw new Error("the ground's heights end");
    state.rewrite(r, (now) => now + (this.added[this.at++] as number));
  }
}

function addTiles(c: ColumnReader, table: string, state: TerrainState): void {
  const heights = new Heights(c.whole(`${table}.height`));
  for (const tile of c.values(`${table}.tile`))
    heights.addTo(state, tileOf(tile, state.width, state.height));
}

const RECTANGLE = ["x", "z", "width", "depth"];

export function groundReader(
  world: ColumnReader,
  c: ColumnReader,
  base: TerrainBase,
  firstFrame: number,
  count: number,
): TerrainReader {
  const state = new TerrainState(base);
  addTiles(world, "ground", state);
  addTiles(c, "ground.changed", state);
  const starts = startsOf(c.values("dig.frame"), count);
  const [x, z, width, depth] = RECTANGLE.map((k) => c.values(`dig.${k}`)) as Uint32Array[] &
    [Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  const heights = new Heights(c.whole("dig.height"));
  const dig = (i: number) => {
    const [x1, z1] = [x[i] as number, z[i] as number];
    const rect = { x1, z1, x2: x1 + (width[i] as number) - 1, z2: z1 + (depth[i] as number) - 1 };
    heights.addTo(state, rect);
    return state.patches([rect]);
  };
  let t = 0;
  const next = (): TerrainFrame => {
    if (t >= count) throw new Error("the ground is read past the chunk's end");
    const patches: TerrainFrame["patches"] = [];
    for (let i = starts[t] as number; i < (starts[t + 1] as number); i++) patches.push(...dig(i));
    return { frame: firstFrame + t++, patches };
  };
  return { firstFrame, count, next, state };
}
