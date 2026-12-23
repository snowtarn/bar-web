// Ordinary explosions, below the radius of a blast (blast-looks.ts), as particles in place of the plain
// flash: a short white-hot core, fire that turns to smoke, sparks, and dust in the ground's own colour.
// A look being tried out (Quality.look). The smoke is thin by the time the fire is gone, so that the
// units in it stay readable.

import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import type { ParticleSystem } from "./particle-systems.ts";
import { Shape } from "./particle-systems.ts";

/** The damage radius the looks are written at. */
export const ORDINARY_RADIUS = 60;

/** The light on the ground around it, for a few frames. */
const GROUND_FLASH: ParticleSystem = {
  shape: Shape.glow,
  ground: true,
  adds: true,
  count: 1,
  life: 14,
  size: 105,
  growth: 1,
  colours: [1, 0.72, 0.36, 0.75, 1, 0.5, 0.18, 0.32, 0, 0, 0, 0],
};

const CORE: ParticleSystem = {
  shape: Shape.glow,
  adds: true,
  count: 1,
  life: 9,
  size: 62,
  growth: 1.5,
  height: 8,
  colours: [1, 0.95, 0.8, 1, 1, 0.75, 0.4, 0.8, 1, 0.45, 0.12, 0],
};

// How hot (r: 1 white, 0 out) a lump is, over smoke of opacity a.
const FIRE_TO_SMOKE = [
  1.3, 0, 0, 0.75, 1.0, 0, 0, 0.85, 0.66, 0, 0, 0.8, 0.36, 0, 0, 0.62, 0.12, 0, 0, 0.42, 0, 0, 0,
  0.26, 0, 0, 0, 0.14, 0, 0, 0, 0.06, 0, 0, 0, 0,
];

const FIREBALLS: ParticleSystem = {
  shape: Shape.billow,
  count: 8,
  life: 20,
  lifeSpread: 18,
  size: 12,
  sizeSpread: 11,
  growth: 0.5,
  speed: 5,
  speedSpread: 4.5,
  drag: 0.84,
  rot: 10,
  rotSpread: 75,
  gravity: 0.05,
  height: 6,
  spread: 8,
  colours: FIRE_TO_SMOKE,
};

const SPARKS: ParticleSystem = {
  shape: Shape.spark,
  count: 11,
  life: 13,
  lifeSpread: 16,
  size: 1.1,
  sizeSpread: 0.7,
  speed: 6,
  speedSpread: 9,
  drag: 0.94,
  rot: 15,
  rotSpread: 65,
  gravity: -0.28,
  height: 5,
  colours: [2.4, 2.0, 1.2, 0, 2.0, 1.1, 0.35, 0, 1.2, 0.4, 0.06, 0, 0, 0, 0, 0],
};

const DUST: ParticleSystem = {
  shape: Shape.dust,
  smoke: true,
  count: 7,
  life: 34,
  lifeSpread: 40,
  size: 13,
  sizeSpread: 10,
  growth: 0.55,
  speed: 5.5,
  speedSpread: 3.5,
  drag: 0.86,
  rot: 72,
  rotSpread: 16,
  gravity: 0.01,
  height: 5,
  colours: [0, 0, 0, 0.5, 0, 0, 0, 0.34, 0, 0, 0, 0.16, 0, 0, 0, 0.06, 0, 0, 0, 0],
};

/** An explosion of a building or a large bomb (written at twice the radius, so scaled less). */
export const LARGE: readonly ParticleSystem[] = [
  { ...GROUND_FLASH, life: 22 },
  { ...DUST, count: 16, life: 50, speed: 8, speedSpread: 6 },
  {
    ...FIREBALLS,
    count: 20,
    life: 34,
    lifeSpread: 44,
    speed: 3,
    speedSpread: 9,
    size: 12,
    sizeSpread: 14,
  },
  { ...CORE, life: 12 },
  { ...SPARKS, count: 34, life: 20, lifeSpread: 24, speed: 8, speedSpread: 12 },
];

export const ORDINARY: readonly ParticleSystem[] = [GROUND_FLASH, DUST, FIREBALLS, CORE, SPARKS];

/** Where a small shot (a bullet, a bolt) hits: a flash, a wisp and a few sparks. */
export const SMALL_HIT: readonly ParticleSystem[] = [
  { ...GROUND_FLASH, life: 8 },
  { ...DUST, count: 2, life: 18, lifeSpread: 14 },
  { ...FIREBALLS, count: 2, life: 12, lifeSpread: 8 },
  { ...CORE, life: 6 },
  { ...SPARKS, count: 6, size: 2, sizeSpread: 1 },
];

/** Where a flame licks: fire only, as hundreds of them hit at once. */
export const FLAME_HIT: readonly ParticleSystem[] = [
  {
    ...FIREBALLS,
    count: 2,
    life: 14,
    lifeSpread: 12,
    speed: 2,
    speedSpread: 2,
    colours: FIRE_TO_SMOKE.map((c, i) => (i % 4 === 3 ? c * 0.35 : c * 0.8)),
  },
];

/** Below this damage radius a hit is a small one. */
const SMALL = 22;

/** Which of the looks an explosion of `def` has: 0 ordinary, 1 a small hit, 2 a flame's, -1 none. */
export function ordinaryLook(def: WeaponDefInfo | undefined, radius: number): number {
  if (!def?.present || def.harmless) return -1;
  if (def.kind === ShotKind.Flame) return 2;
  if (def.kind === ShotKind.Beam || def.kind === ShotKind.Lightning) return 1;
  return radius < SMALL ? 1 : 0;
}
