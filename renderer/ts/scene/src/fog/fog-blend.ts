// When the fog shows which grid: the line-of-sight grid arrives a few
// times a second (every 15 simulation frames from the engine; at a recording's
// own rate from the watch page), and the fog blends from what it showed when a
// grid arrived to that grid over the time grids have been coming apart. The
// backend folds each new grid into its fog texture (what was shown, then the
// new grid filtered) and draws mix(shown, new, t).
//   - The blend lasts the shortest of the last few wall-clock intervals between
//     grids (clamped): grids that did not change are not written, so longer
//     intervals are multiples of the real one, and the shortest is that one.
//   - A grid that comes early starts from what is shown at that moment, so the
//     fog never jumps; one that comes late leaves the fog at the last grid.
//   - A new ally team or a view shown again is shown at once; so is
//     the fog when time did not follow on (restart: a seek), and the next grid.
import type { ViewCopy } from "../reader/view-copy.ts";

const INTERVALS = 4; // the blend lasts the shortest of this many last intervals
const MIN_BLEND_MS = 30;
const MAX_BLEND_MS = 1000;

export class FogBlend {
  /** How far the fog is from what it showed when the newest grid came towards it, 0..1. */
  t = 1;
  /** The blend at which the newest grid arrived (what the backend folds as shown). */
  carried = 1;
  /** Grids folded so far: the backend folds a new one when this changes. */
  folds = 0;
  /** Changes of what the fog shows so far (a new grid or a step of a blend). */
  changes = 0;
  /** How long the current blend lasts, ms (0: shown at once). */
  durationMs = 0;
  /** (checks) A fixed blend shown instead of the clock's, or null; grids still arrive by the clock. */
  held: number | null = null;
  private clock = 1; // the blend by the clock
  private readonly intervals = new Float64Array(INTERVALS);
  private intervalCount = 0;
  private arrivedAt = 0;
  private gridCopies = -1;
  private allyTeam = -1;
  private shown = false;
  private snapNext = false; // the next grid is shown at once

  /** Takes a new grid from `view` if one came, and the blend at time `now` (ms). */
  update(view: ViewCopy, now: number): void {
    if (!view.gridActive) {
      this.shown = false;
      return;
    }
    if (view.gridCopies !== this.gridCopies) this.arrive(view, now);
    else this.advance(now);
  }

  /** Time did not follow on: the newest grid is shown fully now, and the next at once. */
  restart(): void {
    this.snapNext = true;
    this.durationMs = 0;
    this.clock = 1;
    const shown = this.t;
    this.show();
    if (this.t !== shown) this.changes++;
  }

  private arrive(view: ViewCopy, now: number): void {
    const snap = this.snaps(view);
    this.snapNext = false;
    if (snap) this.intervalCount = 0;
    else this.addInterval(now - this.arrivedAt);
    this.carried = this.clock;
    this.durationMs = snap ? 0 : this.blendMs();
    this.arrivedAt = now;
    this.gridCopies = view.gridCopies;
    this.allyTeam = view.gridAllyTeam;
    this.shown = true;
    this.folds++;
    this.changes++;
    this.clock = this.durationMs > 0 ? 0 : 1;
    this.show();
  }

  private advance(now: number): void {
    this.clock =
      this.durationMs > 0 ? Math.min(1, Math.max(0, (now - this.arrivedAt) / this.durationMs)) : 1;
    const shown = this.t;
    this.show();
    if (this.t !== shown) this.changes++;
  }

  private show(): void {
    this.t = this.held ?? this.clock;
  }

  private snaps(view: ViewCopy): boolean {
    return !this.shown || view.gridAllyTeam !== this.allyTeam || this.snapNext;
  }

  private addInterval(ms: number): void {
    this.intervals[this.intervalCount % INTERVALS] = ms;
    this.intervalCount++;
  }

  private blendMs(): number {
    const n = Math.min(this.intervalCount, INTERVALS);
    let shortest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < n; i++) shortest = Math.min(shortest, this.intervals[i] as number);
    return Math.min(MAX_BLEND_MS, Math.max(MIN_BLEND_MS, shortest));
  }
}
