// How a missile's exhaust and trail look, per weapon definition, from what
// the interface carries about it (its kind, size and nuclear flag).
//
// BAR sets these per weapon: the smoke trail by the definition's smokeTrail,
// smokeTime, smokeSize, smokeColor and texture2 (drawn by the engine's
// CSmokeTrailProjectile), the flame at the nozzle by the weapon's cegTag
// (its Missile Thruster GL4 gadget: a length and a width per tag). None of
// those fields is in the interface's weapon record, so the values come from
// rules fitted to BAR's own definitions: small missiles (size up to 2.1) are BAR's
// anti-air missiles with their light trails; larger ones its rockets with dark
// smoke; starburst rockets leave long wide trails that grow with their size,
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

/** A missile up to this size is one of BAR's anti-air missiles (light trail, long flame). */
const SMALL_MISSILE = 2.1;

/** A burning tree's own small explosions (BAR's treefire_* weapons), which spread its fire. */
export function isTreeFire(def: WeaponDefInfo): boolean {
  return def.name.startsWith("treefire_");
}

/** The look of weapon definition `def`'s projectiles. */
export function weaponLook(def: WeaponDefInfo): WeaponLook {
  if (!def.present) return NONE;
  if (def.kind === ShotKind.Missile) return missileLook(def.size);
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
    glowSize: trail ? clamp(def.range / 600, 1, 6.6) : 0,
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

function missileLook(size: number): WeaponLook {
  const small = size <= SMALL_MISSILE;
  return {
    trail: Trail.smoke,
    flameLength: small ? 32 : clamp(8 * size, 13, 32),
    flameWidth: small ? clamp(size * 1.1, 1.2, 3.7) : clamp(size * 0.8, 1.2, 3.7),
    glowSize: 28,
    smokeTime: Math.round(clamp(10 * size - 8, 12, 48)),
    smokeSize: clamp(2.4 * size, 1.4, 12),
    smokeTone: small ? 0.8 : 0.2,
    smokeOpacity: small ? 0.5 : 0.6,
  };
}

function starburstLook(size: number, nuclear: boolean): WeaponLook {
  const length = clamp(3 * size + 12, 20, 105);
  return {
    trail: Trail.smoke,
    flameLength: nuclear ? Math.max(length, 72) : length,
    flameWidth: clamp(0.2 * size + 2.2, 1.8, 7),
    glowSize: size >= 4 ? 44 : 28,
    smokeTime: Math.round(clamp(30 + 3 * size, 30, 130)),
    smokeSize: clamp(9 + 0.75 * size, 10, 35),
    smokeTone: nuclear ? 0.1 : 0.15,
    smokeOpacity: nuclear ? NUCLEAR_SMOKE_OPACITY : 0.6,
  };
}
