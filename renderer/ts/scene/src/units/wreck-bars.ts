// The bars over wrecks being reclaimed or resurrected, as BAR's gui_healthbars_gl4 has them. The page
// reports them (Viewer.setWreckBars); they are drawn with the units' bars.
import { clipW } from "../math/mat4.ts";
import { Bar } from "./unit-bars.ts";
import {
  BAR_ABOVE,
  type DefShapes,
  type LodView,
  markerPixelsOf,
  REPORTED_MIN_MARKERS,
  type UnitBatches,
} from "./unit-batches.ts";

export interface WreckBar {
  /** The feature's id. */
  id: number;
  bar: "reclaim" | "resurrect";
  /** What is left of it to reclaim, or how far it is resurrected: 0 to 1. */
  value: number;
}

/** Where the wrecks are. */
export interface WreckSource {
  readonly shapes: DefShapes;
  /** Writes feature `id`'s place to `out`; false unless it is there and in sight. */
  place(id: number, out: Float32Array): boolean;
  def(id: number): number;
}

export class WreckBars {
  private bars: readonly WreckBar[] = [];
  private readonly at = new Float32Array(3);

  /** The bars there are now, a wreck's one after the other: every other wreck has none. */
  set(bars: readonly WreckBar[]): void {
    this.bars = bars;
  }

  /** After a jump in time nothing is known until the next report. */
  restart(): void {
    this.bars = [];
  }

  /** Adds them to the bars of the units' last build. */
  write(wrecks: WreckSource, view: LodView, units: UnitBatches): void {
    let row = 0;
    let last = -1;
    for (const { id, bar, value } of this.bars) {
      row = id === last ? row + 1 : 0;
      last = id;
      if (!wrecks.place(id, this.at)) continue;
      const def = wrecks.def(id);
      const radius = wrecks.shapes.radius[def] as number;
      if (this.isSmall(radius, view)) continue;
      const lift = (wrecks.shapes.centreY[def] as number) + radius * BAR_ABOVE;
      this.at[1] = (this.at[1] as number) + lift;
      units.addBar(this.at, radius, value, row, Bar[bar]);
    }
  }

  // Whether what stands at `at` is too small on screen for a bar.
  private isSmall(radius: number, view: LodView): boolean {
    const { at } = this;
    const w = clipW(view.viewProjection, at[0] as number, at[1] as number, at[2] as number);
    const diameter = (2 * radius * view.pixelsPerUnit) / Math.max(w, 1e-3);
    return diameter < REPORTED_MIN_MARKERS * markerPixelsOf(view);
  }
}
