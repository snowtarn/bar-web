// The lights of a weapon's shots, as BAR's Deferred rendering GL4 widget gives them: the rules of its
// luaui/configs/DeferredLightsGL4WeaponsConfig.lua (AssignLightsToAllWeapons) by a weapon's type,
// damage, area of effect and colour. Of its values by hand only the nuclear missiles' and the
// junos' are here.
//
// The interface has no damage, edge effectiveness or beam time. The damage is read back from the
// size, which the engine makes of it where a definition sets none (all kinds but cannons); the
// edge effectiveness is what most of BAR's weapons have; the beam time is the beam event's duration.

import { clamp } from "../math/clamp.ts";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { isParalyser } from "./spark-looks.ts";

type Rgb = readonly [number, number, number];

/** A light that burns by itself for some frames. */
export interface Flash {
  radius: number;
  /** Its colour times its strength at first, and `turn` frames later (BAR's wavers between them, too fast to see). */
  colour: Rgb;
  late: Rgb;
  turn: number;
  /** Frames it is at its full strength, and until it is gone. */
  sustain: number;
  life: number;
}

/** A light that moves with a shot. */
export interface Glow {
  radius: number;
  colour: Rgb;
}

/** A light along a beam; what divides its strength has the beam time in it. */
export interface BeamGlow extends Glow {
  /** The light where it hits: all its overlapping hits together. */
  hit: Glow;
}

export interface LightLook {
  shot: Glow | null;
  muzzle: Flash | null;
  blast: Flash | null;
  /** Along a lightning bolt. */
  bolt: Flash | null;
  beam: BeamGlow | null;
}

export const NO_LIGHTS: LightLook = {
  shot: null,
  muzzle: null,
  blast: null,
  bolt: null,
  beam: null,
};

/** The edge effectiveness of most of BAR's weapons. */
const EDGE = 0.15;
/** The engine's size of a shot whose definition sets none: 2 + damage × 0.0025. */
const DAMAGE_PER_SIZE = 400;
const PLAIN_SIZE = 2;
/** A cannon's damage from its area and range: right within a tenth of the strength for most. */
const CANNON_DAMAGE = 1 / 200;
/** BAR's smallest light. */
const SMALLEST = 26;
/** Below these damages a shot has no muzzle flash (gfx_explosion_lights.lua). */
const CANNON_FLASH_DAMAGE = 20;
const BOLT_FLASH_DAMAGE = 10;
/** Frames of a muzzle flash (BAR's falls off exponentially, half gone after two). */
const MUZZLE_LIFE = 4;

/** The colour of a weapon without one. */
const FIRE: Rgb = [1, 0.8, 0.45];
/** BAR's missiles waver between this and their own colour. */
const EXHAUST: Rgb = [0.8, 0.6, 0.27];
const LIGHTNING: Rgb = [0.2, 0.45, 1];
/** A paralysing explosion's, first and late. */
const EMP: Rgb = [0.5, 0.5, 1];
const EMP_LATE: Rgb = [0.25, 0.25, 1];
/** What BAR's explosions turn to where a weapon has no colour of its own for it. */
const EMBER: Rgb = [0.7, 0.55, 0.28];
const NUCLEAR_FLASH: Flash = {
  radius: 3000,
  colour: [0.6, 0.6, 0.56],
  late: [0.2, 0.12, 0.036],
  turn: 60,
  sustain: 30,
  life: 200,
};
const JUNO_FLASH: Flash = {
  radius: 650,
  colour: [0.54, 0.66, 0.27],
  late: [0.19, 0.3, 0.07],
  turn: 100,
  sustain: 15,
  life: 500,
};

/** What the widget works out of a weapon first. */
interface Measures {
  damage: number;
  reach: number;
  strength: number;
  radius: number;
  life: number;
}

const times = (colour: Rgb, by: number): Rgb => [colour[0] * by, colour[1] * by, colour[2] * by];

const mapped = ([r, g, b]: Rgb, change: (channel: number) => number): Rgb => [
  change(r),
  change(g),
  change(b),
];

/** The lights of weapon definition `given`. */
export function lightLook(given: WeaponDefInfo): LightLook {
  if (!given.present || given.harmless) return NO_LIGHTS;
  const def = given.colour.some((c) => c > 0)
    ? given
    : { ...given, colour: [...FIRE] as WeaponDefInfo["colour"] };
  const m = measures(def);
  if (def.kind === ShotKind.Beam) return { ...NO_LIGHTS, beam: beamGlow(def, m) };
  return {
    shot: shotGlow(def, m),
    muzzle: muzzleFlash(def, m),
    blast: blastFlash(def, m),
    bolt: def.kind === ShotKind.Lightning ? boltFlash(m) : null,
    beam: null,
  };
}

function measures(def: WeaponDefInfo): Measures {
  const damage = damageOf(def);
  const reach = def.areaOfEffect * (2 + 1.35 * EDGE);
  const strength = clamp(damage / 1600, 0.1, 0.6) + reach / 2800;
  return {
    damage,
    reach,
    strength,
    radius: Math.max((strength * 75 + reach * 2.4) * 0.33, SMALLEST),
    life: 8 + reach / 400 + strength * 5,
  };
}

/** The damage of weapon `def`, as far as its size or its area and range tell. */
export function damageOf(def: WeaponDefInfo): number {
  if (def.size > PLAIN_SIZE) return (def.size - PLAIN_SIZE) * DAMAGE_PER_SIZE;
  return def.areaOfEffect * def.range * CANNON_DAMAGE;
}

function shotGlow(def: WeaponDefInfo, { strength, radius }: Measures): Glow | null {
  switch (def.kind) {
    case ShotKind.Cannon:
      return {
        radius: Math.max(radius * 0.48, SMALLEST),
        colour: times(def.colour, strength * 0.17),
      };
    case ShotKind.Laser:
      return {
        radius: boltRadius(def, radius, strength),
        colour: times(def.colour, strength * 0.1 + 0.05),
      };
    case ShotKind.Missile:
      return { radius, colour: times(EXHAUST, strength * 0.33) };
    case ShotKind.Starburst:
      return def.nuclear
        ? { radius: 400, colour: times(EXHAUST, 0.6) }
        : { radius, colour: times(EXHAUST, strength * 0.44) };
    case ShotKind.Fireball:
      return { radius: 220, colour: times(def.colour, strength) };
    case ShotKind.Flame:
      return { radius: 72, colour: [0.12, 0.08, 0.04] };
    default:
      return null;
  }
}

const boltRadius = ({ size }: WeaponDefInfo, radius: number, strength: number): number =>
  clamp(4 * Math.min(size, 4) ** 3 + 3 * radius * strength, SMALLEST, 300);

function muzzleFlash(
  def: WeaponDefInfo,
  { damage, reach, strength, radius }: Measures,
): Flash | null {
  const bolt = def.kind === ShotKind.Laser;
  if (!bolt && def.kind !== ShotKind.Cannon) return null;
  if (damage < (bolt ? BOLT_FLASH_DAMAGE : CANNON_FLASH_DAMAGE)) return null;
  const size = (bolt ? boltRadius(def, radius, strength) : reach) * 0.65 * (damage < 150 ? 2.9 : 1);
  return {
    radius: Math.max(size, SMALLEST),
    colour: times(def.colour, strength * 2.3),
    late: times([0.75, 0.72, 0.6], strength * 2.3 * 0.4),
    turn: MUZZLE_LIFE,
    sustain: 0,
    life: MUZZLE_LIFE,
  };
}

// BAR lights a bolt once; the interface has about two events for each.
const boltFlash = ({ strength, radius }: Measures): Flash =>
  flash(33 + radius * 2.5, 0.07 + strength * 0.25, LIGHTNING, LIGHTNING, 4);

function blastFlash(def: WeaponDefInfo, m: Measures): Flash {
  if (def.nuclear) return NUCLEAR_FLASH;
  if (def.name.includes("juno")) return JUNO_FLASH;
  const { colour, kind } = def;
  const { strength, radius, reach, life } = m;
  if (isParalyser(def)) return flash(reach * 0.95, strength * 1.3, EMP, EMP_LATE, life);
  switch (kind) {
    case ShotKind.Lightning:
      return flash(radius * 1.2, strength * 1.25, LIGHTNING, [0.1, 0.3, 0.9], life);
    case ShotKind.Missile:
    case ShotKind.Torpedo:
      return flash(radius, strength * 1.1, colour, EMBER, life);
    case ShotKind.Fireball:
      return flash(220, strength * 0.17, colour, EMBER, life);
    case ShotKind.Flame:
      return flash(radius * 2.5, strength * 0.22, colour, EMBER, life);
    case ShotKind.Bomb:
      return flash(
        reach * 0.95,
        strength * 1.3,
        paler(reddened(colour)),
        dimmed(colour),
        life * 1.2,
      );
    default:
      return isUnitExplosion(def)
        ? flash(reach * 1.2, strength * 2.8, white(colour), dimmed(colour), life * 1.15)
        : flash(reach * 0.95, strength * 1.3, paler(colour), dimmed(colour), life);
  }
}

const paler = (colour: Rgb): Rgb => mapped(colour, (c) => (1.4 + c) / 1.8);
const white = (colour: Rgb): Rgb => mapped(colour, (c) => (1.7 + c) / 2.7);
const reddened = ([r, g, b]: Rgb): Rgb => [r * 1.7, g * 0.4, b * 0.4];
const dimmed = (colour: Rgb): Rgb => times(colour, 0.6);

function flash(radius: number, strength: number, first: Rgb, late: Rgb, life: number): Flash {
  return {
    radius: Math.max(radius, SMALLEST),
    colour: times(first, strength),
    late: times(late, strength),
    turn: life,
    sustain: Math.min(3, life / 4),
    life,
  };
}

/** What a dying unit leaves: named by its size alone, not by a unit's weapon. */
export const isUnitExplosion = ({ kind, name }: WeaponDefInfo): boolean =>
  kind === ShotKind.Cannon && (!name.includes("_") || name.endsWith("_death"));

/** How many of a beam's hits, one a frame and each some frames long, burn at once. */
const HITS_AT_ONCE = 3;

function beamGlow(def: WeaponDefInfo, m: Measures): BeamGlow {
  const across = Math.max(6.3 * Math.min(def.size, 6) ** 2 + 4 * m.radius * m.strength, SMALLEST);
  const pale = mapped(def.colour, (c) => Math.min(1, c + 0.25));
  return {
    radius: across,
    colour: times(pale, m.strength * 0.14),
    hit: {
      radius: Math.max(5.2 * def.areaOfEffect + def.range * 0.08, SMALLEST),
      colour: times(pale, HITS_AT_ONCE * m.strength * 0.055),
    },
  };
}

/** What a beam's light and its hit's are divided by, for a beam fired for `frames` at a time. */
export function beamDivisor(frames: number): number {
  return 0.25 + frames / 30;
}

export function hitDivisor(frames: number): number {
  return Math.max(frames, 1) / 30;
}
