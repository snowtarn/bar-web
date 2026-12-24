// The lights of shots, muzzles, explosions, beams and lightning at the time drawn, for the light map
// (docs/renderer.md, "Lights of shots and explosions"): each a point or a line with a radius and a
// colour (light-looks.ts). A shot's and a beam's light follow the shot and the beam drawn; the others
// are kept from the events in a ring until they have burnt out. All fade in and out.
//
// With a team's view shown a shot's light is there while the shot itself is, a beam's as far as the
// beam is drawn, and an explosion's or a muzzle's if the place is in sight or the team's own.
// Nothing is allocated per frame.

import type { Heightmap } from "../frame/frame-uniforms.ts";
import type { LightView } from "../frame/light-view.ts";
import { clamp } from "../math/clamp.ts";
import { EVENT_RECORD_WORDS, EventType, EventWord, ShotKind } from "../reader/layout.ts";
import { projectileMotion } from "../reader/projectile-motion.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { heightAt } from "../terrain/heights.ts";
import { BEAM_FLOATS, BeamFloat, type BeamInstances, isLaserBeam } from "./beams.ts";
import {
  beamDivisor,
  type Flash,
  hitDivisor,
  type LightLook,
  lightLook,
  NO_LIGHTS,
} from "./light-looks.ts";
import { PROJECTILE_FLOATS, ProjectileFloat, type ProjectileInstances } from "./shot-instances.ts";
import type { ShownSight } from "./sight-watch.ts";

/** Lights drawn at most (a battle of 8 against 8 has some 350 on the whole map). */
export const LIGHT_CAPACITY = 2048;
/** Flashes kept at once (one that has burnt out makes room first, else the oldest). */
export const FLASH_CAPACITY = 2048;

/** Floats per light drawn (webgpu's shaders/light.wgsl `struct Light`): a line, or a point as one of no length. */
export const LIGHT_FLOATS = 12;
export const LightFloat = {
  start: 0,
  radius: 3,
  end: 4,
  startStrength: 7,
  colour: 8,
  endStrength: 11,
} as const;

/** A calm flash takes so many frames to its full strength, and burns so many longer. */
const CALM_RISE = 3;
const CALM_FADE = 9;
/** Frames a shot's light takes to its full strength. */
const SHOT_FADE = 2;
/** A flash is lifted by this share of its radius, and an explosion's by some elmos besides. */
const LIFT = 0.2;
const BLAST_LIFT = 15;
/** A shell's light and a fireball's are this far above them (elmos). */
const SHOT_LIFT = 10;
/** No light is smaller than this many texels of the map in radius; it is dimmer for it instead. */
const SMALLEST_TEXELS = 1.5;
/** A light this far above the ground (elmos) is as strong as on it: buildings are that high. */
const LOW = 40;

const FLASH_FLOATS = 11;
const F = { frame: 0, start: 1, end: 4, weapon: 7, type: 8, team: 9, out: 10 } as const;

/** The kind of light an event makes, or null. */
function flashOf(look: LightLook, type: number): Flash | null {
  if (type === EventType.Explosion) return look.blast;
  if (type === EventType.WeaponFired) return look.muzzle;
  return type === EventType.Beam ? look.bolt : null;
}

export class LightInstances {
  /** The lights at the time drawn (LIGHT_FLOATS each). */
  readonly data = new Float32Array(LIGHT_CAPACITY * LIGHT_FLOATS);
  count = 0;
  /** On: flashes rise and fade over some frames (calmBurning), so that a large fight does not flicker. */
  calm = false;

  private readonly map: Heightmap;
  private readonly view: LightView;
  private looks: LightLook[] = [];
  private readonly flashes = new Float32Array(FLASH_CAPACITY * FLASH_FLOATS);
  private flashesTaken = 0;
  private readonly place = new Float32Array(3);
  private readonly next = new Float32Array(LIGHT_FLOATS);

  /** Lights on the ground of `map`; those outside `view` are left out. */
  constructor(map: Heightmap, view: LightView) {
    this.map = map;
    this.view = view;
  }

  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.looks = [];
    for (const def of defs) this.looks[def.id] = lightLook(def);
  }

  /** Time did not follow on: the flashes go. */
  restart(): void {
    this.flashes.fill(0); // none is burning
    this.flashesTaken = 0;
    this.count = 0;
  }

  /** Takes the explosions, muzzles and lightning among the latest read's events of `epoch`. */
  takeEvents(copy: EventCopy, epoch: number): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      const type = packed & 0xff;
      const weapon = packed >>> 16;
      if (isLaserBeam(type, (packed >>> 8) & 0xff)) continue; // the beam's own light has its hit
      this.take(copy, at, type, weapon);
    }
  }

  private take(copy: EventCopy, at: number, type: number, weapon: number): void {
    const { flashes } = this;
    const flash = flashOf(this.lookOf(weapon), type);
    if (!flash) return;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const to = this.freeSlot(frame) * FLASH_FLOATS;
    const end = type === EventType.Beam ? EventWord.vector : EventWord.position;
    flashes[to + F.frame] = frame;
    flashes[to + F.out] = frame + this.lifeOf(flash);
    flashes[to + F.weapon] = weapon;
    flashes[to + F.type] = type;
    flashes[to + F.team] = (copy.words[at + EventWord.teamFlagsDuration] as number) & 0xff;
    for (let k = 0; k < 3; k++) {
      flashes[to + F.start + k] = copy.floats[at + EventWord.position + k] as number;
      flashes[to + F.end + k] = copy.floats[at + end + k] as number;
    }
    if (type === EventType.Beam) return;
    const lift = flash.radius * LIFT + (type === EventType.Explosion ? BLAST_LIFT : 0);
    flashes[to + F.start + 1] = flashes[to + F.end + 1] =
      (flashes[to + F.start + 1] as number) + lift;
  }

  // The next slot whose flash is out at `frame`: a nuclear flash burns while thousands of others
  // come and go. With all of them burning, the oldest gives way.
  private freeSlot(frame: number): number {
    for (let tries = 0; tries < FLASH_CAPACITY; tries++) {
      const slot = this.flashesTaken++ % FLASH_CAPACITY;
      if ((this.flashes[slot * FLASH_FLOATS + F.out] as number) <= frame) return slot;
    }
    return this.flashesTaken++ % FLASH_CAPACITY;
  }

  private lifeOf({ life }: Flash): number {
    return this.calm ? life + CALM_FADE : life;
  }

  private lookOf(weapon: number): LightLook {
    return this.looks[weapon] ?? NO_LIGHTS;
  }

  /** Writes the lights at simulation time `time` that `sight` shows. */
  build(
    time: number,
    projectiles: ProjectileInstances,
    beams: BeamInstances,
    sight: ShownSight,
  ): void {
    this.count = 0;
    if (time === Number.NEGATIVE_INFINITY) return;
    this.addBeams(beams);
    this.addShots(projectiles, time, sight);
    this.addFlashes(time, sight);
  }

  private addBeams({ data, weapons, durations, count }: BeamInstances): void {
    for (let i = 0; i < count; i++) {
      const glow = this.lookOf(weapons[i] as number).beam;
      if (!glow) continue;
      const at = i * BEAM_FLOATS;
      const end = at + BeamFloat.end;
      const frames = durations[i] as number;
      this.put(data, at + BeamFloat.start, data, end, glow);
      this.next[LightFloat.startStrength] =
        (data[at + BeamFloat.strength] as number) / beamDivisor(frames);
      this.keep();
      if ((data[at + BeamFloat.hit] as number) <= 0) continue;
      this.put(data, end, data, end, glow.hit);
      this.next[LightFloat.startStrength] =
        (data[at + BeamFloat.strength] as number) / hitDivisor(frames);
      this.keep();
    }
  }

  private addShots(projectiles: ProjectileInstances, time: number, sight: ShownSight): void {
    const { data, words, slots } = projectiles;
    const { place, next } = this;
    for (let slot = 0; slot < slots; slot++) {
      const at = slot * PROJECTILE_FLOATS;
      const kindWeapon = words[at + ProjectileFloat.kindWeapon] as number;
      const age = time - (data[at + ProjectileFloat.born] as number);
      if ((kindWeapon & 0xffff) === ShotKind.None || age <= 0) continue;
      const glow = this.lookOf(kindWeapon >>> 16).shot;
      if (!glow) continue;
      const k = time - (data[at + ProjectileFloat.frame] as number);
      projectileMotion(data, at, ProjectileFloat, k, place, false);
      if (!sight.sees(place[0] as number, place[2] as number)) continue;
      place[1] = (place[1] as number) + SHOT_LIFT;
      this.put(place, 0, place, 0, glow);
      next[LightFloat.startStrength] = Math.min(age / SHOT_FADE, 1);
      this.keep();
    }
  }

  private addFlashes(time: number, sight: ShownSight): void {
    const { flashes, next } = this;
    const kept = Math.min(this.flashesTaken, FLASH_CAPACITY);
    for (let i = 0; i < kept; i++) {
      const at = i * FLASH_FLOATS;
      const type = flashes[at + F.type] as number;
      const flash = flashOf(this.lookOf(flashes[at + F.weapon] as number), type);
      const age = time - (flashes[at + F.frame] as number);
      if (!flash || age < 0 || age >= this.lifeOf(flash)) continue;
      const x = flashes[at + F.start] as number;
      const z = flashes[at + F.start + 2] as number;
      if (!sight.sees(x, z) && !sight.owns(flashes[at + F.team] as number)) continue;
      this.put(flashes, at + F.start, flashes, at + F.end, flash);
      const late = Math.min(age / flash.turn, 1);
      for (let k = 0; k < 3; k++) {
        const first = flash.colour[k] as number;
        next[LightFloat.colour + k] = first + ((flash.late[k] as number) - first) * late;
      }
      next[LightFloat.startStrength] = (this.calm ? calmBurning : burning)(flash, age);
      this.keep();
    }
  }

  // The next light: from one place to another, as large and as coloured as `glow`. Its numbers go
  // through `next`, since handing them on as arguments would allocate.
  private put(
    from: Float32Array,
    start: number,
    to: Float32Array,
    end: number,
    glow: { readonly radius: number; readonly colour: ArrayLike<number> },
  ): void {
    const { next } = this;
    for (let k = 0; k < 3; k++) {
      next[LightFloat.start + k] = from[start + k] as number;
      next[LightFloat.end + k] = to[end + k] as number;
      next[LightFloat.colour + k] = glow.colour[k] as number;
    }
    next[LightFloat.radius] = glow.radius;
  }

  // Keeps the next light if it is in view and reaches the ground, `startStrength` strong at both ends.
  private keep(): void {
    const { next, view } = this;
    if (this.count === LIGHT_CAPACITY || !view.holds(next)) return;
    const radius = next[LightFloat.radius] as number;
    const wide = Math.max(radius, view.texel * SMALLEST_TEXELS);
    next[LightFloat.radius] = wide;
    const strength = (next[LightFloat.startStrength] as number) * (radius / wide) ** 2;
    const first = strength * this.nearness(LightFloat.start);
    const last = strength * this.nearness(LightFloat.end);
    if (first <= 0 && last <= 0) return;
    next[LightFloat.startStrength] = first;
    next[LightFloat.endStrength] = last;
    this.data.set(next, this.count++ * LIGHT_FLOATS);
  }

  // 1 for an end of the next light near the ground or the water, 0 for one so high that it does not reach it.
  private nearness(end: number): number {
    const { next, map } = this;
    const ground = heightAt(map, next[end] as number, next[end + 2] as number);
    const above = (next[end + 1] as number) - Math.max(ground, 0) - LOW;
    return clamp(2 - (2 * above) / (next[LightFloat.radius] as number), 0, 1);
  }
}

/** How strong a flash is `age` frames on: up within a frame, then full, then evenly down to nothing. */
export function burning({ sustain, life }: Flash, age: number): number {
  return Math.min(age, 1, (life - age) / (life - sustain));
}

/** As `burning`, but without a jump: it rises and fades slowly, dimmer by as much as it burns longer. */
export function calmBurning({ sustain, life }: Flash, age: number): number {
  const longer = life + CALM_FADE;
  const rise = smooth(age / CALM_RISE);
  return (life / longer) * rise * smooth((longer - age) / (longer - sustain));
}

function smooth(share: number): number {
  const t = clamp(share, 0, 1);
  return t * t * (3 - 2 * t);
}
