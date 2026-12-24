// Which of the drawn models go into the shadow map: not those whose shadow would be only a few
// pixels. A model's instances are one range, so all of them cast if the largest on screen does.
import type { InstanceRanges } from "./instance-ranges.ts";
import { LEVEL_SLOTS, type LevelChoice } from "./level-choice.ts";

/** A shadow shorter than this on screen (pixels) is not drawn. */
export const MIN_SHADOW_PIXELS = 6;

export class ShadowRanges implements InstanceRanges {
  readonly ranges: Uint32Array;
  readonly levels?: Uint8Array;
  readonly partly: Uint8Array; // none: a model that is partly shown throws its whole shadow
  rangeCount = 0;
  private readonly largest: Float32Array; // by key: the pixels across of its largest instance

  private readonly detail: LevelChoice | null;

  /** detail: the ranges it takes have levels of detail, and shadows levels of their own. */
  constructor(keys: number, detail: LevelChoice | null = null) {
    const ranges = detail ? keys * LEVEL_SLOTS : keys;
    this.detail = detail;
    this.ranges = new Uint32Array(ranges * 3);
    this.partly = new Uint8Array(ranges);
    if (detail) this.levels = new Uint8Array(ranges);
    this.largest = new Float32Array(keys);
  }

  /** Before the instances of a frame. */
  begin(): void {
    this.largest.fill(0);
  }

  /** An instance of `key` is drawn `pixels` across. */
  add(key: number, pixels: number): void {
    if (pixels > (this.largest[key] as number)) this.largest[key] = pixels;
  }

  /**
   * Takes the ranges of `drawn` that cast: a shadow is `stretch` times as long as its model is
   * large. The keys start at `keyBase` in the ranges.
   */
  take(drawn: InstanceRanges, stretch: number, keyBase = 0): void {
    this.rangeCount = 0;
    for (let r = 0; r < drawn.rangeCount; r++) {
      const pixels = this.largest[(drawn.ranges[r * 3] as number) - keyBase] as number;
      if (pixels * stretch < MIN_SHADOW_PIXELS) continue;
      this.takeLevel(drawn, r);
      const to = this.rangeCount++ * 3;
      for (let k = 0; k < 3; k++) this.ranges[to + k] = drawn.ranges[r * 3 + k] as number;
    }
  }

  // The level of detail of the shadows of range `r`, for the next range taken.
  private takeLevel(drawn: InstanceRanges, r: number): void {
    if (!this.levels || !this.detail || !drawn.levels) return;
    const key = drawn.ranges[r * 3] as number;
    this.levels[this.rangeCount] = this.detail.shadowOf(key, drawn.levels[r] as number);
  }
}
