// Which level of detail a unit's model is drawn at, for models that have levels (level-loader.ts):
// the coarsest whose error is at most `tolerance` pixels at the unit's size on screen, or what
// stands in for it until it is loaded. Levels are numbered from 1, the finest; OWN_MODEL is the
// model's own file, which a model without levels is always drawn as. A unit goes to a coarser level
// only once that one's error is well below the tolerance, so that one standing at the border of
// two does not flicker between them.

/** The most levels a model has. */
export const MAX_LEVELS = 6;
/** What a unit can be drawn at: its own model and the levels. */
export const LEVEL_SLOTS = MAX_LEVELS + 1;
export const OWN_MODEL = 0;
/** The part of the tolerance a coarser level's error has to be under before a unit goes to it. */
export const COARSER_BELOW = 0.8;
/** A level this much coarser than the wanted one still stands in for it; else the own model does. */
export const COARSER_STAND_IN = 2;

/** A shadow is only an outline, and drawn into a map much coarser than the screen: this many levels coarser. */
const SHADOW_COARSER = 2;

/** The bit of a level in `wanted` and `loaded`. */
export const levelBit = (level: number): number => 1 << level;

/** What is drawn for `wanted`: it, the nearest finer level, a slightly coarser one, the own model. */
export function standIn(loaded: number, wanted: number): number {
  const has = (level: number) => (loaded & levelBit(level)) !== 0;
  for (let level = wanted; level > OWN_MODEL; level--) if (has(level)) return level;
  for (let level = wanted + 1; level <= wanted + COARSER_STAND_IN; level++)
    if (has(level)) return level;
  return OWN_MODEL;
}

export class LevelChoice {
  /** The error allowed on screen, in pixels. */
  tolerance = 1;
  /** Per definition: the levels its units and their shadows needed since `begin`, as bits. */
  readonly wanted: Uint8Array;
  /** Per definition: its nearest unit's pixels per elmo since `begin`. */
  readonly nearness: Float32Array;
  private readonly loaded: Uint8Array; // per definition, as bits
  private readonly counts: Uint8Array; // levels per definition (0: it has none)
  private readonly errors: Float32Array; // elmos, LEVEL_SLOTS per definition
  private last = new Uint8Array(0); // by unit id: the level it needed (0: none yet)

  constructor(defs: number) {
    this.wanted = new Uint8Array(defs);
    this.nearness = new Float32Array(defs);
    this.loaded = new Uint8Array(defs);
    this.counts = new Uint8Array(defs);
    this.errors = new Float32Array(defs * LEVEL_SLOTS);
  }

  /** The errors of a definition's levels in elmos, finest first; none is loaded yet. */
  set(def: number, errors: readonly number[]): void {
    this.counts[def] = Math.min(errors.length, MAX_LEVELS);
    errors.slice(0, MAX_LEVELS).forEach((error, i) => {
      this.errors[def * LEVEL_SLOTS + i + 1] = error;
    });
  }

  setLoaded(def: number, level: number, loaded: boolean): void {
    const others = (this.loaded[def] as number) & ~levelBit(level);
    this.loaded[def] = loaded ? others | levelBit(level) : others;
  }

  reserveIds(slots: number): void {
    if (slots <= this.last.length) return;
    const last = new Uint8Array(slots);
    last.set(this.last);
    this.last = last;
  }

  /** Before the units of a frame. */
  begin(): void {
    this.wanted.fill(0);
    this.nearness.fill(0);
  }

  /** What unit `id` of definition `def` is drawn at, `pixelsPerElmo` being its scale on screen. */
  choose(id: number, def: number, pixelsPerElmo: number): number {
    if (this.counts[def] === 0) return OWN_MODEL;
    const level = this.needed(this.last[id] ?? 0, def, this.tolerance / pixelsPerElmo);
    if (id < this.last.length) this.last[id] = level;
    if (pixelsPerElmo > (this.nearness[def] as number)) this.nearness[def] = pixelsPerElmo;
    return this.drawnFor(def, level);
  }

  /** What the shadow of a unit drawn at `level` is drawn at. */
  shadowOf(def: number, level: number): number {
    if (level === OWN_MODEL) return OWN_MODEL;
    return this.drawnFor(def, Math.min(level + SHADOW_COARSER, this.counts[def] as number));
  }

  private drawnFor(def: number, level: number): number {
    this.wanted[def] = (this.wanted[def] as number) | levelBit(level);
    return standIn(this.loaded[def] as number, level);
  }

  // The level for an error of `allowed` elmos, a unit having needed `before`.
  private needed(before: number, def: number, allowed: number): number {
    const level = this.coarsestWithin(def, allowed);
    if (before === 0 || level <= before) return level;
    return Math.max(before, this.coarsestWithin(def, allowed * COARSER_BELOW));
  }

  private coarsestWithin(def: number, error: number): number {
    let level = this.counts[def] as number;
    while (level > 1 && (this.errors[def * LEVEL_SLOTS + level] as number) > error) level--;
    return level;
  }
}
