// The terrain's changes the shown team has not seen yet: the engine draws its unsynced heightmap,
// in which a crater or a levelled building place appears once the team sees the ground there. The
// interface has the heights as they are, so the changes out of sight wait here, by blocks, and
// each is shown when its middle comes into sight. A change of the whole map is none of the game's:
// a recording's full heights come after its coarse ones, and are shown everywhere at once.

import type { TerrainRect } from "./terrain-copy.ts";

/** A block's side in heightmap vertices. */
export const BLOCK = 8;

/** Whether the shown team sees a place (elmos) now. */
type Sight = (x: number, z: number) => boolean;

const NOTHING: readonly TerrainRect[] = [];

export class UnseenTerrain {
  private readonly width: number;
  private readonly height: number;
  private readonly squareSize: number;
  private readonly columns: number;
  private readonly waiting = new Set<number>();

  /** For a heightmap of width by height vertices, `squareSize` elmos apart. */
  constructor(width: number, height: number, squareSize: number) {
    this.width = width;
    this.height = height;
    this.squareSize = squareSize;
    this.columns = Math.ceil(width / BLOCK);
  }

  /**
   * What to show now of the changed `rects`; the blocks out of sight wait. `lost`: which places
   * changed is not known, and `rects` is the whole map for that.
   */
  shown(rects: readonly TerrainRect[], sight: Sight, lost = false): TerrainRect[] {
    const whole = lost ? undefined : rects.find((rect) => this.isWhole(rect));
    if (whole) {
      this.waiting.clear();
      return [whole];
    }
    return rects.flatMap((rect) => this.shownOf(rect, sight));
  }

  /** The blocks that waited and are in sight now: they wait no longer. */
  seen(sight: Sight): readonly TerrainRect[] {
    if (this.waiting.size === 0) return NOTHING;
    const seen = [...this.waiting].filter((block) => this.inSight(block, sight));
    for (const block of seen) this.waiting.delete(block);
    return seen.map((block) => this.rectOf(block));
  }

  // A rectangle all in sight stays one: its consumers upload it at once.
  private shownOf(rect: TerrainRect, sight: Sight): TerrainRect[] {
    const blocks = this.blocksOf(rect);
    const unseen = blocks.filter((block) => !this.inSight(block, sight));
    if (unseen.length === 0) return [rect];
    for (const block of unseen) this.waiting.add(block);
    return blocks.filter((block) => !this.waiting.has(block)).map((block) => this.rectOf(block));
  }

  private blocksOf(rect: TerrainRect): number[] {
    const blocks: number[] = [];
    for (let j = Math.floor(rect.z1 / BLOCK); j * BLOCK <= rect.z2; j++)
      for (let i = Math.floor(rect.x1 / BLOCK); i * BLOCK <= rect.x2; i++)
        blocks.push(j * this.columns + i);
    return blocks;
  }

  private isWhole({ x1, z1, x2, z2 }: TerrainRect): boolean {
    return x1 === 0 && z1 === 0 && x2 === this.width - 1 && z2 === this.height - 1;
  }

  private inSight(block: number, sight: Sight): boolean {
    const { x1, z1, x2, z2 } = this.rectOf(block);
    return sight(((x1 + x2) / 2) * this.squareSize, ((z1 + z2) / 2) * this.squareSize);
  }

  private rectOf(block: number): TerrainRect {
    const x1 = (block % this.columns) * BLOCK;
    const z1 = Math.floor(block / this.columns) * BLOCK;
    const x2 = Math.min(x1 + BLOCK, this.width) - 1;
    const z2 = Math.min(z1 + BLOCK, this.height) - 1;
    return { x1, z1, x2, z2 };
  }
}
