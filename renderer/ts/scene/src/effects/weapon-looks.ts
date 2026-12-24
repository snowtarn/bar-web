// How a missile's exhaust and trail look, per weapon definition, from what
// the interface carries about it (its kind, size and nuclear flag).
//
// BAR sets these per weapon: the smoke trail by the definition's smokeTrail,
// smokeTime, smokeSize, smokeColor and texture2 (drawn by the engine's
// CSmokeTrailProjectile), the flame at the nozzle by the weapon's cegTag
// (its Missile Thruster GL4 gadget: a length and a width per tag). None of
// those fields is in the interface's weapon record, so the values come from
// rules fitted to BAR's own definitions: a missile's size tells its kind (MISSILES), as
// BAR gives each kind a size of its own; starburst rockets leave long wide trails that grow with their size,
// nuclear ones the longest. Torpedoes leave bubbles under water, as the
// engine's torpedoes do whatever their definition says.

import { clamp } from "../math/clamp.ts";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";

/** What a projectile leaves behind it. */
export const Trail = { none: 0, smoke: 1, bubbles: 2 } as const;
export type Trail = (typeof Trail)[keyof typeof Trail];

export interface WeaponLook {
  trail: Trail;
  /**
   * The flame behind the nozzle: length and half width (elmos; 0: no flame). A shell has its trail's
   * length (frames of its flight; 0: none) and its own size, a flame thrower the length its fire
   * reaches.
   */
  flameLength: number;
  flameWidth: number;
  /** How far behind the shot's place the flame begins (elmos; negative: ahead, inside its model). */
  flameBack: number;
  /** The glow around the flame: its half size (elmos; 0: none). A shell has its trail's half width. */
  glowSize: number;
  /** The smoke: frames a piece of trail lasts, how much its half width grows over them (elmos). */
  smokeTime: number;
  smokeSize: number;
  /** The smoke's grey and its opacity where the trail is new. */
  smokeTone: number;
  smokeOpacity: number;
}

const NONE: WeaponLook = {
  trail: Trail.none,
  flameLength: 0,
  flameWidth: 0,
  flameBack: 0,
  glowSize: 0,
  smokeTime: 0,
  smokeSize: 0,
  smokeTone: 0,
  smokeOpacity: 0,
};

/** Bubbles last at most this many frames (the engine: 40 to 70). */
export const BUBBLE_TIME = 70;

/**
 * A nuclear missile's trail: BAR's railguntrail texture is near opaque (0.95)
 * across most of its width, its grey 0.12 times the definition's smokeColor 0.85.
 */
const NUCLEAR_SMOKE_OPACITY = 0.95;

const DARK_SMOKE = { smokeTone: 0.2, smokeOpacity: 0.6 };
const LIGHT_SMOKE = { smokeTone: 0.8, smokeOpacity: 0.5 };

type MissileLook = Omit<WeaponLook, "trail">;
const missile = (
  [flameLength, flameWidth, flameBack, glowSize]: [number, number, number, number],
  [smokeTime, smokeSize]: [number, number],
  smoke: typeof DARK_SMOKE,
): MissileLook => ({
  flameLength,
  flameWidth,
  flameBack,
  glowSize,
  smokeTime,
  smokeSize,
  ...smoke,
});

/** BAR's missiles by size: the first whose size a weapon's does not exceed, with BAR's flame and smoke. */
const MISSILES: readonly [number, MissileLook][] = [
  [2.015, missile([32, 2.3, -8, 32], [12, 4.4], LIGHT_SMOKE)], // against aircraft
  [2.1, missile([20, 1.65, -16, 22], [8, 1.4], LIGHT_SMOKE)], // a fighter's
  [2.225, missile([13, 1.2, -5.5, 22], [14, 5], DARK_SMOKE)], // a missile truck's
  [2.35, missile([20, 1.8, 3, 28], [14, 9], DARK_SMOKE)], // a gunship's
  [2.42, missile([20, 1.8, 3, 28], [28, 3.3], DARK_SMOKE)], // a rocket bot's
  [2.75, missile([20, 1.8, 3, 28], [20, 7], DARK_SMOKE)], // other small rockets
  [3.15, missile([19, 2.5, 0, 28], [20, 8], DARK_SMOKE)], // heavy rockets
  [4, missile([32, 2.8, 4, 50], [33, 10], DARK_SMOKE)],
  [Number.POSITIVE_INFINITY, missile([28, 3.7, -2, 50], [48, 11.3], DARK_SMOKE)],
];

/** A burning tree's own small explosions (BAR's treefire_* weapons), which spread its fire. */
export function isTreeFire(def: WeaponDefInfo): boolean {
  return def.name.startsWith("treefire_");
}

/** The look of weapon definition `def`'s projectiles. */
export function weaponLook(def: WeaponDefInfo): WeaponLook {
  if (!def.present) return NONE;
  if (def.kind === ShotKind.Missile) return missileLook(def);
  if (def.kind === ShotKind.Starburst) return starburstLook(def.size, def.nuclear);
  if (isShell(def)) return shellLook(def);
  if (def.kind === ShotKind.Flame) return { ...NONE, flameLength: def.range };
  if (def.kind === ShotKind.Torpedo) return { ...NONE, trail: Trail.bubbles };
  return NONE;
}

/**
 * BAR draws a cannon's shell itself unless it has a model, and hides the engine's by a size of nearly
 * nothing. A cannon that damages nothing is a trigger of its scripts: nothing is drawn.
 */
function isShell(def: WeaponDefInfo): boolean {
  return def.kind === ShotKind.Cannon && !def.model && !def.harmless;
}

function shellLook(def: WeaponDefInfo): WeaponLook {
  const trail = hasShellTrail(def);
  return {
    ...NONE,
    flameLength: trail ? SHELL_TRAIL_FRAMES : 0,
    flameWidth: shellSize(def),
    glowSize: trail ? clamp(def.range / 600, 1, 7) : 0,
  };
}

/** BAR's arty-* effects are four to six frames of the flight long. */
const SHELL_TRAIL_FRAMES = 6;

/**
 * Artillery draws a streak behind its shell (cegTag arty-*), other cannons nothing. The interface
 * has no tag: a rule on damage radius and range that is right for 115 of BAR's 123 cannons.
 */
function hasShellTrail({ areaOfEffect, range }: WeaponDefInfo): boolean {
  return areaOfEffect >= 35 && range >= 700 && range >= 8 * areaOfEffect;
}

/**
 * A shell's size as BAR's Plasma Cannon GL4 gadget has it, about its width as seen: by the weapon's
 * own size (2 unless it sets one, which the interface does not carry), its damage radius and range.
 */
function shellSize(def: WeaponDefInfo): number {
  return 1.5 * (2 * 0.55 + def.areaOfEffect / 66 + 2 * Math.min(1, def.range / 1500));
}

/** The largest of those against aircraft have no size of their own: their range tells them. */
const LONG_RANGE = 2000;
const LONG_RANGE_MISSILE = missile([100, 7.5, -35, 60], [20, 9], LIGHT_SMOKE);

function missileLook({ size, range }: WeaponDefInfo): WeaponLook {
  const [first, look] = MISSILES.find(([most]) => size <= most) as [number, MissileLook];
  const long = first === MISSILES[0]?.[0] && range >= LONG_RANGE;
  return { trail: Trail.smoke, ...(long ? LONG_RANGE_MISSILE : look) };
}

function starburstLook(size: number, nuclear: boolean): WeaponLook {
  const length = clamp(3 * size + 12, 20, 105);
  return {
    trail: Trail.smoke,
    flameLength: nuclear ? Math.max(length, 72) : length,
    flameWidth: clamp(0.2 * size + 2.2, 1.8, 7),
    flameBack: nuclear ? -8 : 0,
    glowSize: size >= 4 ? 44 : 28,
    smokeTime: Math.round(clamp(30 + 3 * size, 30, 130)),
    smokeSize: clamp(9 + 0.75 * size, 10, 35),
    smokeTone: nuclear ? 0.1 : 0.15,
    smokeOpacity: nuclear ? NUCLEAR_SMOKE_OPACITY : 0.6,
  };
}
