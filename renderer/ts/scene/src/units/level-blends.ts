// Blends a unit's model from one level of detail into another (level-choice.ts) for a moment,
// pixel by pixel (the 4x4 dither): both are drawn meanwhile, the new one where the threshold is
// below its share, the old one everywhere else.

/** How long a blend takes, milliseconds. */
export const BLEND_MS = 300;
/** The most units blended at once; one more changes at once. */
export const MOST_BLENDS = 256;

/** The fade of a model drawn only where one with the fade `share` is not (model.wgsl). */
export const restOf = (share: number): number => 1 + share;

export class LevelBlends {
  /** Units blended since `begin`. */
  count = 0;
  private now = 0;
  private to = new Uint8Array(0); // by unit id: the level it is drawn at
  private from = new Uint8Array(0); // and the one before
  private started = new Float64Array(0); // when it changed

  reserveIds(slots: number): void {
    if (slots <= this.to.length) return;
    const [to, from, started] = [
      new Uint8Array(slots),
      new Uint8Array(slots),
      new Float64Array(slots),
    ];
    to.set(this.to);
    from.set(this.from);
    started.set(this.started);
    Object.assign(this, { to, from, started });
  }

  /** Before the units of a frame at time `now` (ms). */
  begin(now: number): void {
    this.now = now;
    this.count = 0;
  }

  /**
   * How much of unit `id` shows the level it is drawn at, 0 to 1; the rest shows `before(id)`.
   * drawn: it was drawn in the last frame too (else there is nothing to blend from).
   */
  share(id: number, level: number, drawn: boolean): number {
    if (id >= this.to.length) return 1;
    if (!drawn) this.started[id] = Number.NEGATIVE_INFINITY;
    else if (this.to[id] !== level) {
      this.from[id] = this.to[id] as number;
      this.started[id] = this.now;
    }
    this.to[id] = level;
    const share = (this.now - (this.started[id] as number)) / BLEND_MS;
    if (share >= 1 || this.count === MOST_BLENDS) return 1;
    this.count++;
    return share;
  }

  before(id: number): number {
    return this.from[id] as number;
  }
}
