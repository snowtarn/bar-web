// Files of columns for tests, written as plainly as a reader allows.
import { ColumnReader, ColumnWriter, SchemaWriter } from "../format7/columns.ts";
import { groundReader } from "../format7/ground.ts";
import {
  type TerrainBase,
  type TerrainPatch,
  type TerrainReader,
  TerrainState,
  tileIndex,
} from "../tracks/terrain-track.ts";

/** Whole numbers as varints, floats as they are. */
export const columnWriter = (schema = new SchemaWriter()) =>
  new ColumnWriter(schema, () => ({ encoding: "signed varint", group: 0 }));

export type Rectangles = (frame: number) => TerrainPatch[];

const DIG = ["frame", "x", "z", "width", "depth"] as const;

/** The ground of a game chunk by chunk, over the map's heights in every world file. */
export class GroundWriter {
  private readonly now: TerrainState;

  constructor(heights: TerrainBase) {
    this.now = new TerrainState(heights);
  }

  /** The columns of frames [firstFrame, firstFrame + count), in which `rewritten` changes the ground. */
  put(c: ColumnWriter, firstFrame: number, count: number, rewritten: Rectangles): void {
    this.putStart(c);
    const rows: number[][] = [];
    const added: number[] = [];
    for (let t = 0; t < count; t++)
      for (const p of rewritten(firstFrame + t)) {
        rows.push([t, p.x1, p.z1, p.x2 - p.x1 + 1, p.z2 - p.z1 + 1]);
        added.push(...this.rewrite(p));
      }
    DIG.forEach((name, k) => {
      c.put(
        `dig.${name}`,
        rows.map((row) => row[k] as number),
      );
    });
    c.put("dig.height", added);
  }

  private putStart(c: ColumnWriter): void {
    const { patches } = this.now.tiles(0);
    const added: number[] = [];
    for (const p of patches) this.now.compare(p, (now, base) => added.push(now - base));
    c.put(
      "ground.changed.tile",
      patches.map((p) => tileIndex(p.x1, p.z1, this.now.width)),
    );
    c.put("ground.changed.height", added);
  }

  /** How much each vertex changes. */
  private rewrite(p: TerrainPatch): number[] {
    const before: number[] = [];
    this.now.compare(p, (now) => before.push(now));
    this.now.apply({ frame: 0, patches: [p] });
    const after: number[] = [];
    this.now.compare(p, (now) => after.push(now));
    return after.map((v, i) => v - (before[i] as number));
  }
}

/** The ground of `count` chunks of `frames` frames, from frame 0: opens a chunk at its start. */
export function groundChunks(
  base: TerrainBase,
  frames: number,
  count: number,
  rewritten: Rectangles,
): (chunk: number) => TerrainReader {
  const schema = new SchemaWriter();
  const ground = new GroundWriter(base);
  const files = Array.from({ length: count }, (_, k) => {
    const c = columnWriter(schema);
    ground.put(c, k * frames, frames, rewritten);
    return c.finish();
  });
  const world = new ColumnReader([], new Uint8Array(0));
  return (k) => {
    const c = new ColumnReader(schema.columns, files[k] as Uint8Array);
    return groundReader(world, c, base, k * frames, frames);
  };
}
