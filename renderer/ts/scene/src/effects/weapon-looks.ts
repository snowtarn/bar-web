// How a weapon's shots look in flight, per definition: a missile's flame and smoke, a shell's streak,
// a torpedo's wake.
//
// BAR sets these per weapon: the smoke trail by the definition's smokeTrail,
// smokeTime, smokeSize, smokeColor and texture2 (drawn by the engine's
// CSmokeTrailProjectile), the flame at the nozzle, a shell's streak and a torpedo's wake by the weapon's
// cegTag. None of those fields is in the interface's weapon record. The tag and whether there is smoke
// come from a table by the weapon's name (weapon-effects.ts), the rest, and all of it for a weapon the
// table does not know, from rules fitted to BAR's own definitions: a missile's size tells its kind (MISSILES), as
// BAR gives each kind a size of its own; starburst rockets leave long wide trails that grow with their size,
// nuclear ones the longest. Torpedoes leave bubbles under water, as the
// engine's torpedoes do whatever their definition says.

import { clamp } from "../math/clamp.ts";
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { type FlameLook, type FlameTag, flameLook, NO_FLAME, ORANGE } from "./flame-looks.ts";
import { type WeaponEffect, type WeaponTable, weaponEffect } from "./weapon-effects.ts";

/** What a projectile leaves behind it. */
export const Trail = { none: 0, smoke: 1, bubbles: 2 } as const;
export type Trail = (typeof Trail)[keyof typeof Trail];

/**
 * The flame's sizes stand for something else where there is none: a shell has its trail's length
 * (frames of its flight; 0: none), its own size and its trail's half width in the glow's place, a flame
 * thrower the length its fire reaches, a torpedo its wake's half width.
 */
export interface WeaponLook extends FlameLook {
  trail: Trail;
  /** The smoke: frames a piece of trail lasts, how much its half width grows over them (elmos). */
  smokeTime: number;
  smokeSize: number;
  /** The smoke's grey and its opacity where the trail is new. */
  smokeTone: number;
  smokeOpacity: number;
}

const NONE: WeaponLook = {
  ...NO_FLAME,
  trail: Trail.none,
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

type Smoke = Pick<WeaponLook, "smokeTime" | "smokeSize" | "smokeTone" | "smokeOpacity">;
const smoke = (smokeTime: number, smokeSize: number, shade: typeof DARK_SMOKE): Smoke => ({
  smokeTime,
  smokeSize,
  ...shade,
});

/** BAR's missiles by size: the first whose size a weapon's does not exceed, with BAR's effect and smoke. */
const MISSILES: readonly [number, FlameTag, Smoke][] = [
  [2.015, "missiletrailaa", smoke(12, 4.4, LIGHT_SMOKE)],
  [2.1, "missiletrailfighter", smoke(8, 1.4, LIGHT_SMOKE)],
  [2.225, "missiletrailtiny", smoke(14, 5, DARK_SMOKE)], // a missile truck's
  [2.35, "missiletrailsmall-simple", smoke(14, 9, DARK_SMOKE)], // a gunship's
  [2.42, "missiletrailsmall-simple", smoke(28, 3.3, DARK_SMOKE)], // a rocket bot's
  [2.75, "missiletrailsmall-simple", smoke(20, 7, DARK_SMOKE)], // other small rockets
  [3.15, "missiletrailsmall-red", smoke(20, 8, DARK_SMOKE)], // heavy rockets
  [4, "missiletrailviper", smoke(33, 10, DARK_SMOKE)],
  [Number.POSITIVE_INFINITY, "missiletraillarge-red", smoke(48, 11.3, DARK_SMOKE)],
];

/** A burning tree's own small explosions (BAR's treefire_* weapons), which spread its fire. */
export function isTreeFire(def: WeaponDefInfo): boolean {
  return def.name.startsWith("treefire_");
}

/** The look of weapon definition `def`'s projectiles, by the rules alone for one `table` does not know. */
export function weaponLook(def: WeaponDefInfo, table: WeaponTable = {}): WeaponLook {
  if (!def.present) return NONE;
  const effect = weaponEffect(table, def.name);
  if (def.kind === ShotKind.Missile) return rocketLook(missileLook(def), effect);
  if (def.kind === ShotKind.Starburst) return rocketLook(starburstLook(def), effect);
  if (isShell(def)) return shellLook(def, effect);
  if (def.kind === ShotKind.Flame) return { ...NONE, flameLength: def.range };
  if (def.kind === ShotKind.Torpedo) return torpedoLook(effect);
  return NONE;
}

/** A rocket's look by the rules, corrected by what is known of its effect. */
function rocketLook(look: WeaponLook, effect: WeaponEffect | undefined): WeaponLook {
  if (!effect) return look;
  const trail = effect.smokes ? Trail.smoke : Trail.none;
  return { ...look, ...flameLook(effect.tag), trail };
}

/** Half the width of a torpedo's wake; one without an effect (a depth charge) has only its bubbles. */
const WAKE_WIDTH = 1.7;
function torpedoLook(effect: WeaponEffect | undefined): WeaponLook {
  const share = effect?.tag === "" ? 0 : effect?.tag === "torpedotrail-tiny" ? 0.5 : 1;
  return { ...NONE, trail: Trail.bubbles, flameWidth: WAKE_WIDTH * share };
}

/**
 * BAR draws a cannon's shell itself unless it has a model, and hides the engine's by a size of nearly
 * nothing. A cannon that damages nothing is a trigger of its scripts: nothing is drawn.
 */
function isShell(def: WeaponDefInfo): boolean {
  return def.kind === ShotKind.Cannon && !def.model && !def.harmless;
}

function shellLook(def: WeaponDefInfo, effect: WeaponEffect | undefined): WeaponLook {
  const [frames, halfWidth] = shellTrail(def, effect);
  return { ...NONE, flameLength: frames, flameWidth: shellSize(def), glowSize: halfWidth };
}

/** The trail behind a shell: frames of its flight, half width in elmos. */
type ShellTrail = readonly [frames: number, halfWidth: number];
const NO_TRAIL: ShellTrail = [0, 0];
/** Heavy-Plasma (Fatboy, Goliath): a short tail about as wide as the shell. */
const HEAVY_TRAIL: ShellTrail = [4, 5];
/** BAR's arty-* effects: a thin streak, four to six frames long. */
const streak = ({ range }: WeaponDefInfo): ShellTrail => [6, clamp(range / 600, 1, 7)];

function shellTrail(def: WeaponDefInfo, effect: WeaponEffect | undefined): ShellTrail {
  if (effect?.tag === "heavy-plasma") return HEAVY_TRAIL;
  const isArtillery = effect ? effect.tag.startsWith("arty-") : seemsArtillery(def);
  return isArtillery ? streak(def) : NO_TRAIL;
}

/** Whether a shell whose effect is not known has a streak: a rule right for 115 of BAR's 123 cannons. */
function seemsArtillery({ areaOfEffect, range }: WeaponDefInfo): boolean {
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

function missileLook({ size, range }: WeaponDefInfo): WeaponLook {
  const kind = MISSILES.find(([most]) => size <= most) as (typeof MISSILES)[number];
  const [, tag, trail] = kind;
  const long = kind === MISSILES[0] && range >= LONG_RANGE;
  return {
    trail: Trail.smoke,
    ...(flameLook(long ? "missiletrailaa-large" : tag) ?? NO_FLAME),
    ...(long ? smoke(20, 9, LIGHT_SMOKE) : trail),
  };
}

function starburstLook({ size, nuclear }: WeaponDefInfo): WeaponLook {
  const length = clamp(3 * size + 12, 20, 105);
  return {
    trail: Trail.smoke,
    ...ORANGE,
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
