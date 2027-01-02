// The bars over units that the render interface knows nothing of, as BAR's gui_healthbars_gl4 has
// them: a shield's charge, the reload of a slow weapon, a stockpile, a capture. The page reports
// them (Viewer.setUnitBars); unit-batches.ts puts them under the unit's own bars.

/** What a bar shows (its last float in the bars' array, health-bar.wgsl). */
export const Bar = {
  health: 0,
  build: 1,
  emp: 2,
  paralysed: 3,
  shield: 4,
  reload: 5,
  stockpile: 6,
  capture: 7,
  reclaim: 8,
  resurrect: 9,
  buildTime: 10, // seconds beside the build bar, no fill
} as const;

export interface UnitBar {
  id: number;
  bar: "shield" | "reload" | "stockpile" | "capture";
  /**
   * How full it is, 0 to 1, or the frames between which it fills. A stockpile's is how many are
   * ready plus the progress of the next.
   */
  value: number | readonly [from: number, until: number];
}

/** The most bars reported for one unit: one of each. */
export const MOST_REPORTED = 4;

/** What the unit batches need to know of the bars. */
export interface BarSource {
  barsOf(id: number): readonly UnitBar[];
  /** The bar's value at the time drawn, 0 where it is not drawn. */
  valueOf(bar: UnitBar): number;
}

const NONE: readonly UnitBar[] = [];

export const NO_BARS: BarSource = { barsOf: () => NONE, valueOf: () => 0 };

// BAR draws no bar that is full.
const FULL = 0.999;

export class UnitBars implements BarSource {
  private readonly bars = new Map<number, UnitBar[]>();
  private frame = 0;

  barsOf(id: number): readonly UnitBar[] {
    return this.bars.size === 0 ? NONE : (this.bars.get(id) ?? NONE);
  }

  valueOf({ bar, value }: UnitBar): number {
    if (typeof value !== "number") return this.filled(value[0], value[1]);
    return bar === "stockpile" || value < FULL ? value : 0;
  }

  private filled(from: number, until: number): number {
    const value = (this.frame - from) / (until - from);
    return value > 0 && value < FULL ? value : 0;
  }

  /** The bars there are now: every other unit has none. */
  set(bars: readonly UnitBar[]): void {
    this.bars.clear();
    for (const bar of bars) {
      const own = this.bars.get(bar.id);
      if (own) own.push(bar);
      else this.bars.set(bar.id, [bar]);
    }
  }

  /** The simulation time drawn from now on. */
  advance(frame: number): void {
    this.frame = frame;
  }

  /** After a jump in time nothing is known until the next report. */
  restart(): void {
    this.bars.clear();
  }
}
