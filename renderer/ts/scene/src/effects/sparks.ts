// The sparks where laser beams hit, and the lightning of paralysing (EMP) weapons where they hit, as
// BAR's laserhit effects and its EMP lightning gadget have them (luarules/gadgets/
// gfx_emp_lightning.lua): each a burst of a few streaks from one place, which the shaders
// (sparks.wgsl, sparks.vert/.frag) make from its seed. A beam's burst is at the end of the beam drawn
// and starts anew every few frames; an explosion's are kept in a ring until they are over.
//
// With a team's view shown a beam's sparks are there if its hit is, an explosion's if the place is
// in sight or the explosion the team's own. Nothing is allocated per frame.

import { EVENT_RECORD_WORDS, EventType, EventWord } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { BEAM_FLOATS, BeamFloat, type BeamInstances, isLaserBeam } from "./beams.ts";
import { hash, unit } from "./random-hash.ts";
import type { ShownSight } from "./sight-watch.ts";
import { type EmpLook, empLook, isParalyser } from "./spark-looks.ts";

/** Bursts drawn at most. */
export const SPARK_CAPACITY = 1024;
/** EMP explosions kept at once (the oldest overwritten first). */
export const EMP_CAPACITY = 128;
/** Streaks of a burst, and the straight pieces of each. */
export const SPARK_STREAKS = 5;
export const SPARK_PIECES = 7;

/** Floats per burst drawn (webgpu's shaders/sparks.wgsl `struct Burst`). */
export const SPARK_FLOATS = 8;
export const SparkFloat = {
  place: 0,
  reach: 3, // how far its streaks go (elmos)
  age: 4, // 0..1 of its life
  seed: 5, // 0..1
  lightning: 6, // 1: jagged and blue, 0: straight and hot
  strength: 7,
} as const;

/** Frames a burst lasts. */
const LIGHTNING_LIFE = 7;
const HIT_LIFE = 5;
/** The bursts of an explosion are this far above it (elmos). */
const LIFT = 10;
/** The streaks of a hit go this many times as far as its glow, and those of an EMP beam. */
const HIT_REACH = 1.3;
const EMP_HIT_REACH = 2;

const KEPT_FLOATS = 6;
const K = { frame: 0, place: 1, weapon: 4, team: 5 } as const;

export class SparkInstances {
  /** The bursts at the time drawn (SPARK_FLOATS each). */
  readonly data = new Float32Array(SPARK_CAPACITY * SPARK_FLOATS);
  count = 0;

  private emps: (EmpLook | null)[] = [];
  private paralysers: boolean[] = [];
  private readonly kept = new Float32Array(EMP_CAPACITY * KEPT_FLOATS);
  private taken = 0;

  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.emps = [];
    this.paralysers = [];
    for (const def of defs) {
      this.emps[def.id] = empLook(def);
      this.paralysers[def.id] = isParalyser(def);
    }
  }

  /** Time did not follow on: the bursts go. */
  restart(): void {
    this.taken = 0;
    this.count = 0;
  }

  /** Takes the EMP explosions among the latest read's events of `epoch`. */
  takeEvents(copy: EventCopy, epoch: number): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      const type = packed & 0xff;
      if (type !== EventType.Explosion || isLaserBeam(type, (packed >>> 8) & 0xff)) continue;
      if (this.emps[packed >>> 16]) this.take(copy, at, packed >>> 16);
    }
  }

  private take(copy: EventCopy, at: number, weapon: number): void {
    const { kept } = this;
    const to = (this.taken++ % EMP_CAPACITY) * KEPT_FLOATS;
    kept[to + K.frame] = (copy.words[at + EventWord.frame] as number) | 0;
    for (let k = 0; k < 3; k++)
      kept[to + K.place + k] = copy.floats[at + EventWord.position + k] as number;
    kept[to + K.weapon] = weapon;
    kept[to + K.team] = (copy.words[at + EventWord.teamFlagsDuration] as number) & 0xff;
  }

  /** Writes the bursts at simulation time `time`: those of the beams drawn, and of the explosions `sight` shows. */
  build(time: number, beams: BeamInstances, sight: ShownSight): void {
    this.count = 0;
    const kept = Math.min(this.taken, EMP_CAPACITY);
    for (let i = 0; i < kept; i++) this.addExplosion(i * KEPT_FLOATS, time, sight);
    for (let i = 0; i < beams.count; i++) this.addHit(beams, i, time);
  }

  private addHit({ data, weapons }: BeamInstances, beam: number, time: number): void {
    const from = beam * BEAM_FLOATS;
    const hit = data[from + BeamFloat.hit] as number;
    if (hit <= 0 || this.count === SPARK_CAPACITY) return;
    const lightning = this.paralysers[weapons[beam] as number] === true;
    const phase = data[from + BeamFloat.phase] as number;
    const turn = time / HIT_LIFE + phase;
    // from the beam's phase, not its place among the beams: it moves up as others end
    const seed = hash(Math.floor(turn) * 1031 + Math.floor(phase * 65536));
    const to = this.count++ * SPARK_FLOATS;
    const out = this.data;
    for (let k = 0; k < 3; k++) out[to + k] = data[from + BeamFloat.end + k] as number;
    out[to + SparkFloat.reach] = hit * (lightning ? EMP_HIT_REACH : HIT_REACH);
    out[to + SparkFloat.age] = turn - Math.floor(turn);
    out[to + SparkFloat.seed] = unit(seed);
    out[to + SparkFloat.lightning] = lightning ? 1 : 0;
    out[to + SparkFloat.strength] = data[from + BeamFloat.strength] as number;
  }

  private addExplosion(at: number, time: number, sight: ShownSight): void {
    const { kept } = this;
    const look = this.emps[kept[at + K.weapon] as number];
    const age = time - (kept[at + K.frame] as number);
    if (!look || age < 0 || age >= look.waves * LIGHTNING_LIFE) return;
    const x = kept[at + K.place] as number;
    const z = kept[at + K.place + 2] as number;
    if (!sight.sees(x, z) && !sight.owns(kept[at + K.team] as number)) return;
    const wave = Math.floor(age / LIGHTNING_LIFE);
    // each wave after an explosion is weaker, with fewer bursts
    const left = 1 - wave / look.waves;
    const bursts = Math.ceil(look.bursts * left);
    const seed = hash(Math.round(x) * 73 + Math.round(z) * 179 + (kept[at + K.frame] as number));
    for (let i = 0; i < bursts && this.count < SPARK_CAPACITY; i++) {
      const own = hash(seed + wave * 64 + i);
      const away = i === 0 && wave === 0 ? 0 : look.scatter * Math.sqrt(unit(own));
      const turn = unit(hash(own)) * 2 * Math.PI;
      const to = this.count++ * SPARK_FLOATS;
      const out = this.data;
      out[to] = x + away * Math.cos(turn);
      out[to + 1] = (kept[at + K.place + 1] as number) + LIFT;
      out[to + 2] = z + away * Math.sin(turn);
      out[to + SparkFloat.reach] = look.reach;
      out[to + SparkFloat.age] = age / LIGHTNING_LIFE - wave;
      out[to + SparkFloat.seed] = unit(own);
      out[to + SparkFloat.lightning] = 1;
      out[to + SparkFloat.strength] = 0.4 + 0.6 * left;
    }
  }
}
