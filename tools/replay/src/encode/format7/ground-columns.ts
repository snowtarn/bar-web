// The ground as columns: the tiles that differ from the map's heights in a world file, those
// that differ from that at a chunk's start, and the rectangles rewritten in its frames.
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import {
  type Rect,
  TERRAIN_TILE,
  type TerrainBase,
  type TerrainPatch,
  TerrainState,
  tileIndex,
  tileOf,
} from "../../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import type { GameFrame } from "../replay.ts";

const DIG = ["frame", "x", "z", "width", "depth", "height"] as const;

/** The heights of a rectangle now, as whole steps. */
function heightsIn(state: TerrainState, r: Rect): number[] {
  const out: number[] = [];
  state.compare(r, (now) => out.push(now));
  return out;
}

export class GroundCollector {
  private readonly now: TerrainState;
  private readonly world: TerrainState; // as in the last world file
  private readonly touched = new Set<number>(); // tiles rewritten since then
  private digs = emptyDigs();

  /** @param heights the map's as the reader has them */
  constructor(heights: TerrainBase) {
    this.now = new TerrainState(heights, true);
    this.world = new TerrainState(heights, true);
  }

  startWorld(c: ColumnWriter): void {
    this.world.apply({ frame: 0, patches: this.now.patches([...this.touched].map(this.rectOf)) });
    this.touched.clear();
    const { patches } = this.now.tiles(0);
    const heights: number[] = [];
    for (const p of patches) this.now.compare(p, (now, base) => heights.push(now - base));
    c.put(
      "ground.tile",
      patches.map((p) => tileIndex(p.x1, p.z1, this.now.width)),
    );
    c.put("ground.height", heights);
  }

  private readonly rectOf = (tile: number): Rect => tileOf(tile, this.now.width, this.now.height);

  private changedTiles: number[] = [];
  private changedHeights: number[] = [];

  start(): void {
    this.digs = emptyDigs();
    this.changedTiles = [];
    this.changedHeights = [];
    for (const tile of [...this.touched].sort((a, b) => a - b)) {
      const before = heightsIn(this.world, this.rectOf(tile));
      const added = heightsIn(this.now, this.rectOf(tile)).map((v, i) => v - (before[i] as number));
      if (added.every((v) => v === 0)) continue;
      this.changedTiles.push(tile);
      for (const v of added) this.changedHeights.push(v);
    }
  }

  add(f: GameFrame, t: number): void {
    for (const p of f.terrain) this.dig(p, t);
  }

  private dig(p: TerrainPatch, t: number): void {
    const before = heightsIn(this.now, p);
    this.now.apply({ frame: t, patches: [p] });
    const after = heightsIn(this.now, p);
    this.touch(p);
    this.digs.frame.push(t);
    this.digs.x.push(p.x1);
    this.digs.z.push(p.z1);
    this.digs.width.push(p.x2 - p.x1 + 1);
    this.digs.depth.push(p.z2 - p.z1 + 1);
    after.forEach((v, i) => {
      this.digs.height.push(v - (before[i] as number));
    });
  }

  private touch(p: Rect): void {
    const tile = TERRAIN_TILE;
    for (let z = p.z1 - (p.z1 % tile); z <= p.z2; z += tile)
      for (let x = p.x1 - (p.x1 % tile); x <= p.x2; x += tile)
        this.touched.add(tileIndex(x, z, this.now.width));
  }

  finish(c: ColumnWriter): void {
    c.put("ground.changed.tile", this.changedTiles);
    c.put("ground.changed.height", this.changedHeights);
    for (const name of DIG) c.put(`dig.${name}`, this.digs[name]);
  }
}

const emptyDigs = () =>
  Object.fromEntries(DIG.map((k) => [k, []])) as unknown as Record<(typeof DIG)[number], number[]>;
