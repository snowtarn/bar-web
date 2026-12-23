// The units that are paralysed or cloaked: as their records say in every frame read (older recordings
// and engines do not), and as the page reports them where the engine runs (Viewer.setUnitStates),
// which also knows how far a unit is paralysed. A unit is in a state if either says so. One that
// cloaks or decloaks while it is watched turns over FADE_FRAMES, as in BAR's unit shader.
import { Flags } from "../reader/layout.ts";

export interface UnitState {
  id: number;
  /** Paralyse damage as a share of the maximum health: from 1 the unit is stunned. */
  paralysis: number;
  cloaked: boolean;
}

/** What the unit batches need to know of the states. */
export interface StateSource {
  /** Paralyse damage as a share of the maximum health, 0 for most. */
  paralysisOf(id: number): number;
  /** How far unit `id` is cloaked, 0 (not) to 1. */
  cloakOf(id: number): number;
}

export const NO_STATES: StateSource = { paralysisOf: () => 0, cloakOf: () => 0 };

export const FADE_FRAMES = 15;

/** Units as last read, their flags by id (UnitMirror). */
export interface FlaggedUnits {
  readonly count: number;
  readonly ids: ArrayLike<number>;
  readonly flags: ArrayLike<number>;
}

/** A record says only that a unit is stunned, not how far beyond. */
const STUNNED = 1;

/** The units one source calls cloaked. */
interface Cloaked {
  readonly ids: Set<number>;
  known: boolean; // told since the start or the last jump
}

const nobodyKnown = (): Cloaked => ({ ids: new Set(), known: false });

export class UnitStates implements StateSource {
  private readonly paralysis = new Map<number, number>();
  private readonly stunned = new Set<number>(); // by the records
  private readonly recorded = nobodyKnown();
  private readonly reported = nobodyKnown();
  private readonly cloak = new Map<number, number>();
  private drawn = Number.NaN;
  private step = 0;

  paralysisOf(id: number): number {
    const reported = this.paralysis.size === 0 ? 0 : (this.paralysis.get(id) ?? 0);
    return this.stunned.has(id) ? Math.max(STUNNED, reported) : reported;
  }

  cloakOf(id: number): number {
    return this.cloak.size === 0 ? 0 : (this.cloak.get(id) ?? 0);
  }

  /** The page's report: every unit it does not name is in no state. */
  set(states: readonly UnitState[]): void {
    this.paralysis.clear();
    this.reported.ids.clear();
    for (const { id, paralysis, cloaked } of states) {
      if (paralysis > 0) this.paralysis.set(id, paralysis);
      if (cloaked) this.addCloaked(this.reported, id);
    }
    this.reported.known = true;
  }

  /** What the records of the frame just read say. */
  read({ count, ids, flags }: FlaggedUnits): void {
    this.stunned.clear();
    this.recorded.ids.clear();
    for (let i = 0; i < count; i++) {
      const id = ids[i] as number;
      const own = flags[id] as number;
      if (own & Flags.Stunned) this.stunned.add(id);
      if (own & Flags.Cloaked) this.addCloaked(this.recorded, id);
    }
    this.recorded.known = true;
  }

  // One that its source's first word calls cloaked was so before, and is at once.
  private addCloaked(source: Cloaked, id: number): void {
    source.ids.add(id);
    if (!this.cloak.has(id)) this.cloak.set(id, source.known ? 0 : 1);
  }

  /** Turns the cloaking and decloaking units on to simulation time `frame`. */
  advance(frame: number): void {
    this.step = Math.max(0, frame - this.drawn) / FADE_FRAMES || 0;
    this.drawn = frame;
    if (this.step > 0 && this.cloak.size > 0) this.cloak.forEach(this.turn);
  }

  private readonly turn = (level: number, id: number): void => {
    const next = level + (this.isCloaked(id) ? this.step : -this.step);
    if (next <= 0) this.cloak.delete(id);
    else if (level < 1 || next < 1) this.cloak.set(id, Math.min(1, next));
  };

  private isCloaked(id: number): boolean {
    return this.recorded.ids.has(id) || this.reported.ids.has(id);
  }

  /** After a jump in time nothing is known until the next frame or report. */
  restart(): void {
    this.paralysis.clear();
    this.stunned.clear();
    this.cloak.clear();
    for (const source of [this.recorded, this.reported]) {
      source.ids.clear();
      source.known = false;
    }
    this.drawn = Number.NaN;
  }
}
