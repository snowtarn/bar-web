// The fire and smoke of fresh wrecks, as BAR's gadget gfx_fire_gl4.lua gives
// them: a unit that dies and leaves something burns there for some three
// seconds and smokes for ten. The interface has no event for the death, but
// one for what it leaves: a wreck (`<unit>_dead`), or a heap (`<unit>_heap`)
// that no wreck made way for. Only a dying unit makes these; one reclaimed or
// unfinished leaves none. The numbers are the gadget's.
//
// As the gadget does, a wreck's fire is drawn if the shown team saw the unit die,
// also once it has lost sight of the place, and otherwise not at all.
//
// A wreck older than the events read again after a seek does not smoke then.

import {
  EVENT_RECORD_WORDS,
  EventType,
  EventWord,
  FeatureEventFlags,
  ShotKind,
} from "../reader/layout.ts";
import type { FeatureDefInfo, UnitDefInfo, WeaponDefInfo } from "../reader/records.ts";
import type { EventCopy } from "../reader/shot-copies.ts";
import { Die, type FireParticles, type FireSource, How, Ring } from "./fire-particles.ts";
import { hash, unit } from "./random-hash.ts";

/** Fresh wrecks kept at once (the oldest goes first). */
const CAPACITY = 256;
/** A heap this close to a wreck gone in the same frame is what is left of that. */
const SAME_PLACE = 8;
/** The gadget lights nothing below this height: it is under water. */
const LOWEST = -4;
/** A particle lives at most this many times its kind's longest life (the gadget: 3.8, for the largest units). */
const LONGEST_LIVES = 2;

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);

/** What the wreck of a unit gives off (the gadget's spawnWreckageFire). */
export interface WreckFireLook {
  radius: number;
  scale: number; // of the sizes
  rise: number;
  life: number;
  flames: number; // particles a frame
  smoke: number;
  /** Frames until the flames shrink, until they are gone and until the smoke is. */
  shrinks: number;
  burns: number;
  smokes: number;
  /** A large wreck burns in this many places, up to `spread` from its middle (0: in one). */
  places: number;
  spread: number;
}

/** The fire of a unit's wreck; one that carried a flamethrower burns larger and longer. */
export function wreckFireLook(def: UnitDefInfo, flamethrower: boolean): WreckFireLook {
  const size = Math.max(def.radius / 42, 0.001);
  const wreck = clamp(size ** 0.9, 0.2, 2.8);
  const boost = flamethrower ? 2 : 1;
  const visual = wreck * boost;
  const area = (def.footprintX * def.footprintZ) / 64; // in the engine's squares of 8 elmos
  const bias = def.building ? 1 + Math.min(0.65, area / 120) : 1;
  const spread = clamp((visual * bias - 1.05) / 1.25, 0, 1);
  const lasts = clamp(wreck, 0.5, 1) * 1.2 * (flamethrower ? 1.2 : 1);
  return {
    radius: Math.max(3.5, 10 * visual * (spread > 0 ? 0.6 : 1)),
    scale: visual * (1 - 0.5 * spread),
    rise: visual,
    life: clamp(size ** 1.2, 0.4, LONGEST_LIVES),
    flames: 1.1 * 0.82 * boost,
    smoke: 0.35 * 1.3 * boost,
    shrinks: lasts * (spread > 0 ? 18 : 30),
    burns: lasts * 90,
    smokes: lasts * 30 + 290,
    places: spread > 0 ? 3 + Math.floor(spread * 3.99) : 0,
    spread: (5 + 9 * spread) * visual,
  };
}

interface Wreck {
  id: number;
  look: WreckFireLook | undefined;
  made: number; // the frame
  x: number;
  y: number;
  z: number;
  /** Its fire is drawn. */
  seen: boolean;
}

/** Whether the shown team sees a place now. */
export type Sight = (x: number, z: number) => boolean;

export class WreckFires implements FireSource {
  private readonly wrecks = Array.from(
    { length: CAPACITY },
    (): Wreck => ({ id: 0, look: undefined, made: 0, x: 0, y: 0, z: 0, seen: false }),
  );
  private written = 0;
  // By feature definition, for wrecks and heaps of units: the fire, and which are wrecks.
  private looks: (WreckFireLook | undefined)[] = [];
  private isWreck: boolean[] = [];

  setDefs(
    features: readonly FeatureDefInfo[],
    units: readonly UnitDefInfo[],
    weapons: readonly WeaponDefInfo[],
  ): void {
    const byName = new Map(units.filter((def) => def.present).map((def) => [def.name, def]));
    const flamers = flamethrowers(weapons);
    this.isWreck = features.map((def) => def.name.endsWith("_dead"));
    this.looks = features.map((def) => {
      const dead = byName.get(def.name.replace(/_(dead|heap)$/, ""));
      if (!dead || dead.name === def.name) return undefined;
      return wreckFireLook(dead, flamers.has(dead.name));
    });
  }

  /** Whether features of definition `def` are what is left of a unit. */
  ofUnit(def: number): boolean {
    return this.looks[def] !== undefined;
  }

  /** Time did not follow on: the wrecks go; the next read finds the freshest again. */
  restart(): void {
    this.written = 0;
  }

  /** Takes the wrecks made in a read's events of `epoch`, seen or not as `sight` has it. */
  read(events: EventCopy, epoch: number, sight: Sight): void {
    for (let i = 0; i < events.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (!isFeature(events, at, epoch, FeatureEventFlags.Created)) continue;
      const def = defOf(events, at);
      if (this.looks[def] && !this.wasWreck(events, at, epoch)) this.add(events, at, def, sight);
    }
  }

  // Whether what the event at `made` made is what is left of a wreck, not of a unit. The
  // events that announce the feature table after a seek name no place: nor are those fresh.
  private wasWreck(events: EventCopy, made: number, epoch: number): boolean {
    const { words, floats } = events;
    const x = floats[made + EventWord.position] as number;
    const z = floats[made + EventWord.position + 2] as number;
    if (x === 0 && z === 0) return true;
    for (let i = 0; i < events.count; i++) {
      const at = i * EVENT_RECORD_WORDS;
      if (!isFeature(events, at, epoch, FeatureEventFlags.Removed)) continue;
      if (words[at + EventWord.frame] !== words[made + EventWord.frame]) continue;
      const dx = (floats[at + EventWord.position] as number) - x;
      const dz = (floats[at + EventWord.position + 2] as number) - z;
      if (this.isWreck[defOf(events, at)] && dx * dx + dz * dz < SAME_PLACE ** 2) return true;
    }
    return false;
  }

  /** Another view is shown: a wreck counts as seen if its place is in sight now. */
  lookAgain(sight: Sight): void {
    for (const wreck of this.wrecks) wreck.seen = sight(wreck.x, wreck.z);
  }

  private add(events: EventCopy, at: number, def: number, sight: Sight): void {
    const { words, floats } = events;
    const y = floats[at + EventWord.position + 1] as number;
    if (y < LOWEST) return;
    const wreck = this.wrecks[this.written++ % CAPACITY] as Wreck;
    wreck.id = words[at + EventWord.unitId] as number;
    wreck.look = this.looks[def];
    wreck.made = (words[at + EventWord.frame] as number) | 0;
    wreck.x = floats[at + EventWord.position] as number;
    wreck.y = y;
    wreck.z = floats[at + EventWord.position + 2] as number;
    wreck.seen = sight(wreck.x, wreck.z);
  }

  want(f: number, particles: FireParticles): void {
    for (let i = 0; i < Math.min(this.written, CAPACITY); i++) {
      const { look, made, seen } = this.wrecks[i] as Wreck;
      const age = f - made;
      if (!seen || !look || age < 0 || age > look.smokes) continue;
      particles.want(Ring.wreckSmoke, look.smoke * smokeAt(look, age));
      if (age <= look.burns) particles.want(Ring.wreckFlame, look.flames);
    }
  }

  lay(f: number, particles: FireParticles): void {
    for (let i = 0; i < Math.min(this.written, CAPACITY); i++) {
      const wreck = this.wrecks[i] as Wreck;
      const { look, made, seen } = wreck;
      const age = f - made;
      if (!seen || !look || age < 0 || age > look.smokes) continue;
      particles.seed(wreck.id * 6151 + made * 31 + f * 104729);
      smoke(wreck, look, f, particles);
      if (age <= look.burns) burn(wreck, look, f, particles);
    }
  }
}

/** The units that carry a flamethrower: a weapon's name starts with its unit's. */
function flamethrowers(weapons: readonly WeaponDefInfo[]): Set<string> {
  const flames = weapons.filter((def) => def.present && def.kind === ShotKind.Flame);
  return new Set(flames.map((def) => def.name.slice(0, def.name.indexOf("_"))));
}

/** How strong a wreck's smoke is at an age: 1, then down to 0.2 at its end. */
export function smokeAt(look: WreckFireLook, age: number): number {
  const from = look.smokes * 0.2;
  return 1 - 0.8 * Math.max(0, (age - from) / (look.smokes - from));
}

/** What is left of a wreck's flames at an age: 1, then down to 0. */
export function flamesAt(look: WreckFireLook, age: number): number {
  return 1 - clamp((age - look.shrinks) / (look.burns - look.shrinks), 0, 1);
}

function smoke(wreck: Wreck, look: WreckFireLook, f: number, to: FireParticles): void {
  const { how, dice } = to;
  const strength = smokeAt(look, f - wreck.made);
  how[How.rate] = look.smoke * strength;
  const count = to.count(Ring.wreckSmoke);
  how[How.size] = look.scale;
  how[How.life] = look.life;
  how[How.alpha] = strength;
  how[How.radius] = look.radius;
  how[How.drift] = 0.15;
  for (let n = 0; n < count; n++) {
    const at = to.make(Ring.wreckSmoke, f);
    to.smoke(at);
    how[How.lift] = look.radius * (0.4 + 0.6 * (dice[Die.lift] as number));
    placeOn(wreck, look, to);
    to.place(at);
  }
}

function burn(wreck: Wreck, look: WreckFireLook, f: number, to: FireParticles): void {
  const { how, dice } = to;
  const left = flamesAt(look, f - wreck.made);
  const fade = left * left;
  const shrunk = 0.03 + 0.97 * left;
  const radius = look.radius * shrunk * fade;
  how[How.rate] = look.flames * left * fade;
  const count = to.count(Ring.wreckFlame);
  how[How.rise] = look.rise * (0.45 + 0.55 * shrunk) * (0.08 + 0.92 * fade);
  how[How.size] = look.scale * shrunk * (0.05 + 0.95 * fade);
  how[How.life] = look.life * (0.1 + 0.9 * left) * (0.04 + 0.96 * fade);
  how[How.alpha] = 0.55 * left * fade;
  how[How.radius] = radius;
  how[How.drift] = 0.4;
  for (let n = 0; n < count; n++) {
    const at = to.make(Ring.wreckFlame, f);
    to.flame(at);
    how[How.lift] = 0.3 * radius * (dice[Die.lift] as number);
    placeOn(wreck, look, to);
    to.place(at);
  }
}

// Finds the point a particle starts about: one of the places a wreck burns in (its
// middle, or one around it), and `lift` above that.
function placeOn(wreck: Wreck, look: WreckFireLook, { how, dice }: FireParticles): void {
  const place = Math.floor((dice[Die.where] as number) * (look.places + 1));
  const seed = hash(wreck.id * 31 + place);
  const away = place < look.places ? look.spread * (0.55 + 0.45 * unit(seed)) : 0;
  const angle = ((place + unit(hash(seed + 1)) - 0.5) / Math.max(look.places, 1)) * Math.PI * 2;
  how[How.x] = wreck.x + Math.cos(angle) * away;
  how[How.y] = wreck.y + (how[How.lift] as number);
  how[How.z] = wreck.z + Math.sin(angle) * away;
}

function isFeature(events: EventCopy, at: number, epoch: number, flag: number): boolean {
  const { words } = events;
  if (words[at + EventWord.epoch] !== epoch) return false;
  if (((words[at + EventWord.typeKindWeapon] as number) & 0xff) !== EventType.Feature) return false;
  return (((words[at + EventWord.teamFlagsDuration] as number) >>> 8) & flag) !== 0;
}

function defOf(events: EventCopy, at: number): number {
  return (events.words[at + EventWord.typeKindWeapon] as number) >>> 16;
}
