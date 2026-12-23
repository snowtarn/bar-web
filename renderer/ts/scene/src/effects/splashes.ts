// Splashes where shots go off at the water's surface, as BAR's gadget gfx_watersplash.lua makes them:
// over water with nothing standing there, an explosion near enough to the surface is a splash and
// nothing else (splash-looks.ts says which). Taken from the events as they are read, so a jump in time,
// whose first frame brings the events of the moments before, has them too.
import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { FrameCopy } from "../reader/interface-reader.ts";
import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  UNIT_RECORD_WORDS,
  UnitWord,
} from "../reader/layout.ts";
import type { UnitDefInfo, WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { heightAt } from "../terrain/heights.ts";
import { type Emitter, UP } from "./particle-systems.ts";
import { hash } from "./random-hash.ts";
import type { ShownSight } from "./sight-watch.ts";
import { SPLASH_LOOKS, type SplashLook, splashLook, splashMeasure } from "./splash-looks.ts";
import { inPicture, type PictureView, type WaterParticles } from "./water-particles.ts";

/** Splashes kept at once. */
export const SPLASH_CAPACITY = 512;

/** Floats per splash. */
const FLOATS = 6;
const S = { frame: 0, x: 1, z: 2, look: 3, seed: 4, team: 5 } as const;

/** A unit higher than this over the water does not stand in it. */
const AFLOAT = 30;

export class Splashes {
  private readonly ring = new Float32Array(SPLASH_CAPACITY * FLOATS);
  private written = 0;
  /** By weapon: how near the surface it must go off (splashMeasure), and the splash then. */
  private measures = new Float32Array(0);
  private looks = new Uint8Array(0);
  private unitDefs: readonly (UnitDefInfo | undefined)[] = [];
  /** By event of the latest read: whether it is a splash. */
  private readonly taken: Uint8Array;
  private readonly heightmap: Heightmap;
  private readonly emitter: Emitter = { x: 0, y: 0, z: 0, dir: UP, scale: 1, seed: 0, age: 0 };

  /** capacity: the events a read can bring. */
  constructor(heightmap: Heightmap, capacity: number) {
    this.heightmap = heightmap;
    this.taken = new Uint8Array(capacity);
  }

  /** The weapons; none splashes on a map without water. */
  setWeapons(defs: readonly WeaponDefInfo[], hasWater: boolean): void {
    this.measures = Float32Array.from(defs, (def) => (hasWater ? splashMeasure(def) : 0));
    this.looks = Uint8Array.from(defs, splashLook);
  }

  setUnitDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.unitDefs = defs;
  }

  /** Time did not follow on: the splashes go. */
  restart(): void {
    this.written = 0;
  }

  /** Takes the splashes among the latest read's events of `epoch`; `units` is the frame they came with. */
  takeEvents(copy: EventCopy, epoch: number, units: FrameCopy): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      const splash = copy.words[at + EventWord.epoch] === epoch && this.isSplash(copy, at, units);
      this.taken[i] = splash ? 1 : 0;
      if (splash) this.take(copy, at);
    }
  }

  /** Whether event `i` of the latest read is a splash, and so no explosion. */
  took(i: number): boolean {
    return this.taken[i] === 1;
  }

  private isSplash({ words, floats }: EventCopy, at: number, units: FrameCopy): boolean {
    const packed = words[at + EventWord.typeKindWeapon] as number;
    if ((packed & 0xff) !== EventType.Explosion) return false;
    const measure = this.measures[packed >>> 16] ?? 0;
    if (measure === 0) return false;
    const x = floats[at + EventWord.position] as number;
    const y = floats[at + EventWord.position + 1] as number;
    const z = floats[at + EventWord.position + 2] as number;
    if (Math.abs(y) > measure || heightAt(this.heightmap, x, z) >= 0) return false;
    return !this.standsAt(units, x, z);
  }

  // Whether a unit stands or swims at (x, z), also one destroyed in this frame.
  private standsAt({ words, floats, unitCount }: FrameCopy, x: number, z: number): boolean {
    for (let i = 0; i < unitCount; i++) {
      const w = i * UNIT_RECORD_WORDS;
      const def = this.unitDefs[(words[w + UnitWord.defTeamFlags] as number) & 0xffff];
      if (!def || (floats[w + UnitWord.y] as number) > AFLOAT) continue;
      const reach = Math.max(def.footprintX, def.footprintZ) / 2;
      const dx = (floats[w + UnitWord.x] as number) - x;
      const dz = (floats[w + UnitWord.z] as number) - z;
      if (Math.abs(dx) < reach && Math.abs(dz) < reach) return true;
    }
    return false;
  }

  private take({ words, floats }: EventCopy, at: number): void {
    const s = (this.written % SPLASH_CAPACITY) * FLOATS;
    this.written++;
    const { ring } = this;
    const frame = (words[at + EventWord.frame] as number) | 0;
    const x = floats[at + EventWord.position] as number;
    const z = floats[at + EventWord.position + 2] as number;
    ring[s + S.frame] = frame;
    ring[s + S.x] = x;
    ring[s + S.z] = z;
    ring[s + S.look] = this.looks[(words[at + EventWord.typeKindWeapon] as number) >>> 16] ?? 0;
    // exact as a float
    ring[s + S.seed] = hash(frame * 7919 + Math.round(x) * 31 + Math.round(z)) & 0xffffff;
    ring[s + S.team] = (words[at + EventWord.teamFlagsDuration] as number) & 0xff;
  }

  /** Adds the splashes in `view` at simulation time `time` that `sight` shows to `out`. */
  build(time: number, sight: ShownSight, view: PictureView, out: WaterParticles): void {
    const { ring, emitter } = this;
    const count = Math.min(this.written, SPLASH_CAPACITY);
    // the latest first: if there is no room for all, the oldest are left out
    for (let i = 1; i <= count; i++) {
      const s = ((this.written - i) % SPLASH_CAPACITY) * FLOATS;
      const look = SPLASH_LOOKS[ring[s + S.look] as number] as SplashLook;
      const age = time - (ring[s + S.frame] as number);
      if (!(age >= 0 && age < look.span)) continue;
      const x = ring[s + S.x] as number;
      const z = ring[s + S.z] as number;
      if (!inPicture(view, x, z, look.reach, out.leastPixels)) continue;
      if (!look.forAll && !sight.sees(x, z) && !sight.owns(ring[s + S.team] as number)) continue;
      emitter.x = x;
      emitter.z = z;
      emitter.seed = ring[s + S.seed] as number;
      emitter.age = age;
      out.emit(look.systems, emitter);
    }
  }
}
