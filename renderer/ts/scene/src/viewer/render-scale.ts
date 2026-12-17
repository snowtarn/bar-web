// The render scale: how many canvas pixels the renderer draws per CSS
// pixel. The page's interface (HTML) stays at the screen's full resolution;
// only the canvas is drawn at this ratio and stretched by the browser.
// Fixed, or adaptive: lowered one step when the frames are slow and raised
// again when they are fast, within bounds, on a ladder of a few ratios (so
// the canvas is reallocated rarely), with hysteresis:
// - a ratio that was too slow is not tried again for a while (longer each time);
// - a step down that did not make the frames faster is undone, and the ratio
//   is not lowered below it for a while (the cost was not the pixels).
// Frame times are the intervals between animation frames; windows of about a
// second are judged by their median, so a single long frame changes nothing.

/** The bounds of the adaptive ratio, canvas pixels per CSS pixel. */
export interface ScaleBounds {
  min: number;
  max: number;
}

/** What the screen is: its pixel ratio and its shorter side in CSS pixels. */
export interface ScreenSize {
  pixelRatio: number;
  shortSide: number;
}

/** The setting: adaptive within the default bounds, or a fixed ratio. */
export type ScaleSetting = "auto" | number;

export const DEFAULT_CAP = 2; // canvas pixels per CSS pixel at most, by default
export const SMALL_SCREEN_CAP = 1.5; // on a phone with a high ratio (looks nearly the same there)
const SMALL_SCREEN_SIDE = 500; // CSS pixels: a shorter side up to this is a phone's
const HIGH_RATIO = 2; // a ratio above this on a small screen is capped lower
const MIN_RATIO = 1; // the adaptive ratio goes no lower (unless the screen's is lower)
const FIXED_MIN = 0.5;

const STEP = 0.8; // each step down draws at most 0.64 of the pixels
const WINDOW_MS = 1000;
const MIN_SAMPLES = 5; // a window needs this many frames (a slow device draws few)
const MAX_INTERVAL_MS = 500; // longer intervals are a hidden page or a stall, not drawing
export const SLOW_MS = 1000 / 45; // a median over this lowers the ratio
export const FAST_MS = 1000 / 55; // a median under this (some windows in a row) raises it
const FAST_WINDOWS = 3;
const KEEP = 0.92; // a step down is kept only if the median fell below this share
const RETRY_MS = 10_000; // a ratio found too slow waits this long before it is tried again (doubling)
const FLOOR_MS = 60_000; // a step down that did not help waits this long (doubling)
const MAX_WAIT_MS = 300_000;

/** The ratio the canvas is drawn at by default: the screen's, capped (lower on a phone). */
export function defaultBounds(screen: ScreenSize): ScaleBounds {
  const max = Math.min(screen.pixelRatio, isPhoneScreen(screen) ? SMALL_SCREEN_CAP : DEFAULT_CAP);
  return { min: Math.min(MIN_RATIO, max), max };
}

/** A phone's screen: a short side and a high pixel ratio. */
export function isPhoneScreen(screen: ScreenSize): boolean {
  return screen.shortSide <= SMALL_SCREEN_SIDE && screen.pixelRatio > HIGH_RATIO;
}

/** The address's or the menu's value: "auto" (or none) or a ratio such as 1.5. */
export function scaleSetting(value: string | null): ScaleSetting {
  if (value === null || value === "" || value === "auto") return "auto";
  const ratio = Number(value);
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw new Error(`scale: ${value} is not auto or a ratio`);
  return ratio;
}

/** A fixed ratio as the device can draw it: at most its own ratio, at least FIXED_MIN. */
export function fixedRatio(ratio: number, screen: ScreenSize): number {
  return Math.max(FIXED_MIN, Math.min(ratio, screen.pixelRatio));
}

/** The scale a setting asks for: adaptive within `bounds` (default: the screen's), or fixed. */
export function renderScaleFor(
  setting: ScaleSetting,
  screen: ScreenSize,
  bounds: ScaleBounds = defaultBounds(screen),
): RenderScale {
  return setting === "auto"
    ? new RenderScale(bounds)
    : RenderScale.fixed(fixedRatio(setting, screen));
}

/** The ratios from max down to min, each about STEP of the one before. */
export function ladder({ min, max }: ScaleBounds): number[] {
  if (max <= min) return [max];
  const steps = Math.ceil(Math.log(max / min) / Math.log(1 / STEP) - 1e-9);
  return Array.from({ length: steps + 1 }, (_, i) => max * (min / max) ** (i / steps));
}

/** Medians of frame intervals over windows of about a second, without allocating per frame. */
class FrameWindow {
  private readonly samples = new Float64Array(256);
  private count = 0;
  private started = -1;

  // Adds an interval; returns the window's median when it is complete, else -1.
  add(now: number, intervalMs: number): number {
    if (this.started < 0) this.started = now;
    if (intervalMs > 0 && intervalMs <= MAX_INTERVAL_MS && this.count < this.samples.length)
      this.samples[this.count++] = intervalMs;
    if (now - this.started < WINDOW_MS || this.count < MIN_SAMPLES) return -1;
    const median = this.median();
    this.reset();
    return median;
  }

  reset(): void {
    this.count = 0;
    this.started = -1;
  }

  private median(): number {
    const sorted = this.samples.subarray(0, this.count).sort();
    return sorted[this.count >> 1] as number;
  }
}

/** Why the ratio last changed, for the page's information. */
export type ScaleChange = "start" | "slow" | "fast" | "no-gain" | "fixed";

export class RenderScale {
  private readonly levels: number[];
  private level = 0; // index into levels; 0 is the highest ratio
  private readonly window = new FrameWindow();
  private readonly retryAt: number[]; // per level: not raised to it before this time
  private readonly retryMs: number[];
  private floorUntil = 0; // not lowered below `floor` before this time
  private floor = Number.POSITIVE_INFINITY;
  private floorMs = FLOOR_MS;
  private fastWindows = 0;
  private settling = false; // the window after a change is not judged (reallocation)
  private medianBefore = -1; // after a step down: the median before it, to judge the step
  /** How many times the ratio changed, and why last. */
  changes = 0;
  lastChange: ScaleChange = "start";
  /** The latest window's median frame interval, ms (-1 before the first). */
  medianMs = -1;

  /** Adaptive within `bounds`, from `start` (the nearest level; default the highest). */
  constructor(bounds: ScaleBounds, start: number = bounds.max) {
    this.levels = ladder(bounds);
    this.level = nearestLevel(this.levels, start);
    this.retryAt = this.levels.map(() => 0);
    this.retryMs = this.levels.map(() => RETRY_MS);
  }

  /** A ratio that never changes. */
  static fixed(ratio: number): RenderScale {
    const scale = new RenderScale({ min: ratio, max: ratio });
    scale.lastChange = "fixed";
    return scale;
  }

  /** Canvas pixels per CSS pixel now. */
  get ratio(): number {
    return this.levels[this.level] as number;
  }

  get adaptive(): boolean {
    return this.levels.length > 1;
  }

  get bounds(): ScaleBounds {
    return { min: this.levels[this.levels.length - 1] as number, max: this.levels[0] as number };
  }

  /** One frame drawn at `now` (ms), `intervalMs` after the one before. */
  frame(now: number, intervalMs: number): void {
    if (!this.adaptive) return;
    const median = this.window.add(now, intervalMs);
    if (median >= 0) this.judge(now, median);
  }

  private judge(now: number, median: number): void {
    this.medianMs = median;
    if (this.settling) {
      this.settling = false;
      return;
    }
    if (this.medianBefore >= 0) {
      const before = this.medianBefore;
      this.medianBefore = -1;
      if (median > before * KEEP) {
        this.undoStep(now);
        return;
      }
    }
    if (median > SLOW_MS) this.slow(now, median);
    else if (median < FAST_MS) this.fast(now);
    else this.fastWindows = 0;
  }

  private slow(now: number, median: number): void {
    this.fastWindows = 0;
    const lower = this.level + 1;
    if (lower >= this.levels.length) return;
    if (lower > this.floor && now < this.floorUntil) return;
    this.blockRetry(this.level, now);
    this.medianBefore = median;
    this.change(lower, "slow");
  }

  private fast(now: number): void {
    this.fastWindows++;
    const higher = this.level - 1;
    if (this.fastWindows < FAST_WINDOWS || higher < 0) return;
    if (now < (this.retryAt[higher] as number)) return;
    this.change(higher, "fast");
  }

  // The step down did not make the frames faster: back up, and stay at or above it a while.
  private undoStep(now: number): void {
    const back = this.level - 1;
    this.floor = back;
    this.floorUntil = now + this.floorMs;
    this.floorMs = Math.min(MAX_WAIT_MS, this.floorMs * 2);
    this.retryAt[back] = 0;
    this.change(back, "no-gain");
  }

  // A ratio found too slow waits before it is tried again, twice as long each time.
  private blockRetry(level: number, now: number): void {
    this.retryAt[level] = now + (this.retryMs[level] as number);
    this.retryMs[level] = Math.min(MAX_WAIT_MS, (this.retryMs[level] as number) * 2);
  }

  private change(level: number, why: ScaleChange): void {
    this.level = level;
    this.fastWindows = 0;
    this.settling = true;
    this.window.reset();
    this.changes++;
    this.lastChange = why;
  }
}

function nearestLevel(levels: number[], ratio: number): number {
  let best = 0;
  for (let i = 1; i < levels.length; i++)
    if (Math.abs((levels[i] as number) - ratio) < Math.abs((levels[best] as number) - ratio))
      best = i;
  return best;
}
