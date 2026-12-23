// How explosions look under water: BAR's generators for torpedoes (genericshellexplosion-*-uw) and for
// what stands on the sea floor (genericbuildingexplosion-*-uw) as particle systems: pale froth where
// others have fire, foam that spreads and fades, and here bubbles in place of its specks. No flash, no smoke.
//
// The names tell small, medium and large torpedoes apart, whose area of damage is mostly the same. The
// interface has the area alone, so one look grows with its root (blast-looks.ts), slowly as BAR's do.

import { type ParticleSystem, Shape } from "./particle-systems.ts";

const FROTH = [0.34, 0.4, 0.43, 0.01, 0.2, 0.24, 0.27, 0.008, 0, 0, 0, 0.01];
// drawn as smoke, whose shape takes two thirds of it
const FOAM = [
  0, 0, 0, 0, 0.3, 0.37, 0.41, 0.12, 0.21, 0.27, 0.3, 0.1, 0.09, 0.12, 0.14, 0.05, 0, 0, 0, 0,
];
const BUBBLE = [0.32, 0.41, 0.46, 0, 0.28, 0.36, 0.4, 0, 0.15, 0.2, 0.23, 0, 0, 0, 0, 0];

// Bubbles: thrown out, soon slowed, then rising a fifth of an elmo a frame as those a torpedo trails.
const bubbles = (system: Partial<ParticleSystem> & { count: number }): ParticleSystem => ({
  shape: Shape.ring,
  life: 24,
  lifeSpread: 40,
  size: 0.5,
  sizeSpread: 1.1,
  growth: 0.01,
  speed: 0.6,
  speedSpread: 2.4,
  drag: 0.88,
  rot: 10,
  rotSpread: 90,
  gravity: 0.027,
  spread: 3,
  colours: BUBBLE,
  ...system,
});

/** A torpedo's, at a damage radius of 16. */
export const UNDERWATER_SMALL: readonly ParticleSystem[] = [
  {
    shape: Shape.smoke,
    count: 4,
    life: 34,
    lifeSpread: 22,
    size: 6,
    sizeSpread: 5,
    growth: 0.3,
    speed: 0.2,
    speedSpread: 0.5,
    drag: 0.95,
    rot: 90,
    spread: 3,
    colours: FOAM,
  },
  {
    shape: Shape.fire,
    count: 4,
    life: 7,
    lifeSpread: 8,
    size: 2.5,
    sizeSpread: 4,
    growth: 1.2,
    sizeMod: 0.98,
    speed: 1,
    speedSpread: 2,
    drag: 0.9,
    rot: 30,
    rotSpread: 25,
    height: 2,
    colours: FROTH,
  },
  bubbles({ count: 8 }),
  bubbles({ count: 10, extra: true }),
];

/** A large one's, as when a building on the sea floor goes, at a damage radius of 170. */
export const UNDERWATER_LARGE: readonly ParticleSystem[] = [
  {
    shape: Shape.smoke,
    count: 15,
    life: 55,
    lifeSpread: 35,
    size: 12,
    sizeSpread: 18,
    growth: 0.4,
    speed: 1,
    speedSpread: 4,
    drag: 0.95,
    rot: 60,
    rotSpread: 40,
    spread: 28,
    colours: FOAM,
  },
  {
    shape: Shape.fire,
    count: 16,
    life: 4,
    lifeSpread: 13,
    size: 10,
    sizeSpread: 14,
    growth: 0.35,
    speed: 3.8,
    speedSpread: 9.5,
    drag: 0.82,
    rot: 45,
    rotSpread: 32,
    height: 2,
    colours: FROTH,
  },
  bubbles({ count: 20, size: 0.8, sizeSpread: 2, speed: 2, speedSpread: 6, spread: 16 }),
  bubbles({
    count: 36,
    size: 0.7,
    sizeSpread: 1.4,
    speed: 1,
    speedSpread: 8,
    spread: 24,
    lifeSpread: 60,
    extra: true,
  }),
];
