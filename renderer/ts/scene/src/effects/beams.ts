// Laser beams, as BAR's Beam Laser GL4 gadget draws them: one beam per emitter
// for as long as it fires, then fading over a few frames. A weapon that fires
// makes a beam event every simulation frame, each lasting some frames; drawn one
// by one they would lie over each other and add up to far too bright. So the
// beams are kept here by emitter (the unit, the weapon and about where it
// fires from), each with its latest event's ends, and written as instances
// for the time drawn. Its hits are drawn with it too, as one glow at its end:
// each event's explosion would add up in the same way. Lightning is not kept here (shot-instances.ts).
// With a team's view shown a beam is drawn if its start is in sight, an enemy's only as
// far as the sight reaches (the gadget's CLIP_BEAM_TO_LOS).
// Nothing is allocated per frame.

import { EVENT_RECORD_WORDS, EventType, EventWord, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { type BeamLook, beamLook } from "./beam-looks.ts";
import type { ShownSight } from "./sight-watch.ts";

/** Beams kept at once (the longest unseen goes first). */
export const BEAM_CAPACITY = 1024;

/** Floats per beam drawn (webgpu's shaders/beam.wgsl `struct Beam`); the last is unused. */
export const BEAM_FLOATS = 16;
export const BeamFloat = {
  start: 0,
  width: 3,
  end: 4,
  strength: 7, // 1 while fired, then fading to 0
  colour: 8,
  falloff: 11, // how much dimmer it is at its end
  flare: 12,
  phase: 13, // 0..1, apart for each beam
  hit: 14, // the glow at its end: half its size (0: none)
} as const;

/** A beam event is the same emitter's as one that started at most this far from it. */
const EMITTER_REACH = 24;
/** An emitter that stopped for longer than this (frames) starts a new beam. */
const PAUSE = 2;
/** A beam this share of its weapon's range or longer hit nothing. */
const MISSED = 0.99;
/** A beam's way is looked at for sight in steps of this many elmos. */
const SIGHT_STEP = 16;
/** The flare goes after this share of the fading. */
const FLARE_SHARE = 0.4;

// Floats per beam kept: its ends, its first and latest event's frame, how long that lasts, its
// weapon, its team.
const KEPT_FLOATS = 11;
const K = { start: 0, end: 3, first: 6, last: 7, duration: 8, weapon: 9, team: 10 } as const;

const LASER_BEAM = EventType.Beam | (ShotKind.Beam << 8);

/** Whether an event of this type and kind is drawn here: a laser beam, or its hit. */
export function isLaserBeam(type: number, kind: number): boolean {
  return (type === EventType.Beam || type === EventType.Explosion) && kind === ShotKind.Beam;
}

export class BeamInstances {
  /** The beams at the time drawn (BEAM_FLOATS each). */
  readonly data = new Float32Array(BEAM_CAPACITY * BEAM_FLOATS);
  /** By beam drawn: its weapon, and the frames its latest event lasts (for its light, lights.ts). */
  readonly weapons = new Uint16Array(BEAM_CAPACITY);
  readonly durations = new Uint16Array(BEAM_CAPACITY);
  count = 0;

  private looks: BeamLook[] = [];
  private readonly kept = new Float32Array(BEAM_CAPACITY * KEPT_FLOATS);
  private readonly units = new Uint32Array(BEAM_CAPACITY);
  private keptCount = 0;

  setWeapons(defs: readonly WeaponDefInfo[]): void {
    this.looks = [];
    for (const def of defs) this.looks[def.id] = beamLook(def);
  }

  /** Time did not follow on: the beams go. */
  restart(): void {
    this.keptCount = 0;
    this.count = 0;
  }

  /** Takes the beams among the latest read's events of `epoch`. */
  takeEvents(copy: EventCopy, epoch: number): void {
    for (let i = 0; i < copy.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (copy.words[at + EventWord.epoch] !== epoch) continue;
      const packed = copy.words[at + EventWord.typeKindWeapon] as number;
      if ((packed & 0xffff) === LASER_BEAM) this.take(copy, at, packed >>> 16);
    }
  }

  private take(copy: EventCopy, at: number, weapon: number): void {
    if (!this.looks[weapon]) return;
    const { kept } = this;
    const frame = (copy.words[at + EventWord.frame] as number) | 0;
    const unit = copy.words[at + EventWord.unitId] as number;
    let beam = this.emitter(copy.floats, at + EventWord.position, unit, weapon, frame);
    if (beam < 0) beam = this.newBeam();
    const b = beam * KEPT_FLOATS;
    const ends = (kept[b + K.last] as number) + (kept[b + K.duration] as number);
    if (kept[b + K.weapon] !== weapon || frame > ends + PAUSE) kept[b + K.first] = frame;
    for (let k = 0; k < 3; k++) {
      kept[b + K.start + k] = copy.floats[at + EventWord.position + k] as number;
      kept[b + K.end + k] = copy.floats[at + EventWord.vector + k] as number;
    }
    kept[b + K.last] = frame;
    const packed = copy.words[at + EventWord.teamFlagsDuration] as number;
    kept[b + K.duration] = packed >>> 16;
    kept[b + K.team] = packed & 0xff;
    kept[b + K.weapon] = weapon;
    this.units[beam] = unit;
  }

  // The nearest beam in reach of the same unit and weapon from before `frame`
  // (one of `frame` itself is another mount's), or -1.
  private emitter(
    from: Float32Array,
    at: number,
    unit: number,
    weapon: number,
    frame: number,
  ): number {
    const { kept } = this;
    let nearest = -1;
    let least = EMITTER_REACH * EMITTER_REACH;
    for (let i = 0; i < this.keptCount; i++) {
      const b = i * KEPT_FLOATS;
      if (this.units[i] !== unit || kept[b + K.weapon] !== weapon) continue;
      if ((kept[b + K.last] as number) >= frame) continue;
      const dx = (kept[b + K.start] as number) - (from[at] as number);
      const dy = (kept[b + K.start + 1] as number) - (from[at + 1] as number);
      const dz = (kept[b + K.start + 2] as number) - (from[at + 2] as number);
      const distance = dx * dx + dy * dy + dz * dz;
      if (distance > least) continue;
      least = distance;
      nearest = i;
    }
    return nearest;
  }

  // A place for a new beam: after the others, or the longest unseen one's.
  private newBeam(): number {
    let place = this.keptCount;
    if (place < BEAM_CAPACITY) this.keptCount++;
    else {
      place = 0;
      for (let i = 1; i < BEAM_CAPACITY; i++)
        if (this.lastFrame(i) < this.lastFrame(place)) place = i;
    }
    this.kept[place * KEPT_FLOATS + K.weapon] = -1;
    return place;
  }

  private lastFrame(beam: number): number {
    return this.kept[beam * KEPT_FLOATS + K.last] as number;
  }

  /**
   * Writes the beams that show at simulation time `time`, of those whose start
   * `sight` shows, and forgets those that have faded.
   */
  build(time: number, sight: ShownSight): void {
    this.count = 0;
    let left = 0;
    for (let i = 0; i < this.keptCount; i++) {
      const b = i * KEPT_FLOATS;
      const look = this.looks[this.kept[b + K.weapon] as number] as BeamLook;
      const over = time - (this.kept[b + K.last] as number) - (this.kept[b + K.duration] as number);
      const faded = over / look.fade;
      if (faded >= 1) continue;
      if (left !== i) this.move(i, left);
      const at = left * KEPT_FLOATS;
      const unit = this.units[left++] as number;
      if (time < (this.kept[at + K.first] as number)) continue;
      const share = this.shownShare(at, sight);
      if (share > 0) this.write(at, unit, look, Math.max(faded, 0), share);
    }
    this.keptCount = left;
  }

  // How much of the beam kept at `b` is shown, from its start on (0: none, 1: all).
  private shownShare(b: number, sight: ShownSight): number {
    const { kept } = this;
    const x = kept[b + K.start] as number;
    const z = kept[b + K.start + 2] as number;
    if (!sight.sees(x, z)) return 0;
    if (sight.owns(kept[b + K.team] as number)) return 1;
    const dx = (kept[b + K.end] as number) - x;
    const dz = (kept[b + K.end + 2] as number) - z;
    const steps = Math.ceil(Math.sqrt(dx * dx + dz * dz) / SIGHT_STEP); // Math.hypot allocates
    for (let i = 1; i <= steps; i++)
      if (!sight.sees(x + (dx * i) / steps, z + (dz * i) / steps)) return (i - 1) / steps;
    return 1;
  }

  private move(from: number, to: number): void {
    this.kept.copyWithin(to * KEPT_FLOATS, from * KEPT_FLOATS, (from + 1) * KEPT_FLOATS);
    this.units[to] = this.units[from] as number;
  }

  // The first `share` of the beam kept at `b` as the next instance, `faded` (0..1) of its way out.
  private write(b: number, unit: number, look: BeamLook, faded: number, share: number): void {
    const { kept, data } = this;
    this.weapons[this.count] = kept[b + K.weapon] as number;
    this.durations[this.count] = kept[b + K.duration] as number;
    const to = this.count++ * BEAM_FLOATS;
    let squared = 0;
    for (let k = 0; k < 3; k++) {
      const start = kept[b + K.start + k] as number;
      const end = kept[b + K.end + k] as number;
      squared += (end - start) * (end - start);
      data[to + BeamFloat.start + k] = start;
      data[to + BeamFloat.end + k] = share < 1 ? start + (end - start) * share : end;
      data[to + BeamFloat.colour + k] = look.colour[k] as number;
    }
    data[to + BeamFloat.width] = look.width;
    data[to + BeamFloat.strength] = 1 - faded * faded * (3 - 2 * faded);
    const reach = Math.min(squared / (look.range * look.range), 1);
    data[to + BeamFloat.falloff] = 0.1 + 0.5 * reach;
    data[to + BeamFloat.hit] = share === 1 && reach < MISSED * MISSED ? look.hit : 0;
    data[to + BeamFloat.flare] = faded <= FLARE_SHARE ? look.flare : 0;
    // from what stays the same while the unit and its aim move
    data[to + BeamFloat.phase] = ((kept[b + K.first] as number) * 0.618 + unit * 0.37) % 1;
  }
}
