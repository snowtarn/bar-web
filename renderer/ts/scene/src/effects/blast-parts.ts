// What the explosions being tried out are put together from (blast-styles.ts), written at a damage radius
// of ORDINARY_RADIUS. Nearly all of it happens in the first tenth of a second: the flash is two or three
// frames, and what is thrown starts fast and is stopped by its drag, then hangs or falls.

import { type ParticleSystem, Shape } from "./particle-systems.ts";

/** Light in the colour of its weapon, around the white core. */
export const FLASH: ParticleSystem = {
  shape: Shape.glow,
  adds: true,
  tinted: true,
  count: 1,
  life: 4,
  size: 52,
  growth: 9,
  height: 8,
  colours: [1, 1, 1, 1.8, 1, 0.95, 0.85, 0.9, 0, 0, 0, 0],
};

export const FLASH_CORE: ParticleSystem = {
  shape: Shape.flash,
  adds: true,
  count: 1,
  life: 3,
  size: 24,
  growth: 5,
  height: 8,
  colours: [1, 0.98, 0.9, 2, 1, 0.9, 0.7, 1, 0, 0, 0, 0],
};

export const FLASH_ON_GROUND: ParticleSystem = {
  shape: Shape.glow,
  ground: true,
  adds: true,
  tinted: true,
  count: 1,
  life: 6,
  size: 110,
  colours: [1, 0.97, 0.9, 0.5, 1, 0.85, 0.6, 0.18, 0, 0, 0, 0],
};

/** What the flash leaves in the middle for some frames: hot, but no fire. */
export const AFTERGLOW: ParticleSystem = {
  shape: Shape.glow,
  adds: true,
  count: 1,
  delay: 2,
  life: 11,
  size: 46,
  growth: -1.5,
  height: 6,
  colours: [1, 0.75, 0.4, 1.3, 1, 0.5, 0.15, 0.8, 0.9, 0.25, 0.04, 0.3, 0, 0, 0, 0],
};

// Earth: how bright against the ground (r), how grey (g), opacity (a).
const earth = (bright: number, grey: number, opacity: readonly number[]): number[] =>
  opacity.flatMap((a) => [bright, grey, 0, a]);

/** Dirt thrown up in jets from the middle, falling back. */
export const DIRT_JETS: ParticleSystem = {
  shape: Shape.jet,
  count: 14,
  life: 20,
  lifeSpread: 16,
  size: 4,
  sizeSpread: 5,
  growth: 0.22,
  speed: 8,
  speedSpread: 11,
  drag: 0.85,
  rot: 4,
  rotSpread: 48,
  gravity: -0.3,
  colours: earth(0.36, 0, [1, 1, 0.95, 0.75, 0]),
};

// Lumps: how bright against the ground (r), how far through its life (g: they tumble by it).
const TUMBLING = [0.3, 0, 0, 1, 0.3, 1, 0, 1];

export const CLODS: ParticleSystem = {
  shape: Shape.clod,
  count: 14,
  life: 20,
  lifeSpread: 22,
  size: 1,
  sizeSpread: 1.5,
  speed: 4,
  speedSpread: 7,
  drag: 0.98,
  rot: 8,
  rotSpread: 50,
  gravity: -0.42,
  height: 3,
  colours: TUMBLING,
};

/** Dust pushed out low over the ground, paler than it. */
export const DUST: ParticleSystem = {
  shape: Shape.earth,
  smoke: true,
  count: 9,
  life: 24,
  lifeSpread: 34,
  size: 9,
  sizeSpread: 6,
  sizeMod: 0.88,
  growth: 2.6,
  speed: 7,
  speedSpread: 6,
  drag: 0.8,
  rot: 62,
  rotSpread: 24,
  gravity: 0.01,
  height: 5,
  colours: earth(1.2, 0.35, [0.75, 0.6, 0.38, 0.2, 0.08, 0]),
};

/** A shock wave: a thin ring of dust over the ground, fast at first. */
export const WAVE: ParticleSystem = {
  shape: Shape.wave,
  ground: true,
  count: 1,
  life: 17,
  size: 25,
  sizeMod: 0.86,
  growth: 26,
  colours: earth(1.35, 0.4, [0.8, 0.65, 0.4, 0.18, 0]),
};

/** The dust that the shock wave lifts, behind it. */
export const WAVE_DUST: ParticleSystem = {
  ...DUST,
  count: 40,
  life: 20,
  lifeSpread: 16,
  size: 7,
  speed: 20,
  speedSpread: 3,
  drag: 0.86,
  rot: 84,
  rotSpread: 5,
  colours: earth(1.4, 0.35, [0.36, 0.32, 0.22, 0.1, 0]),
};

export const SPARKS: ParticleSystem = {
  shape: Shape.spark,
  count: 14,
  life: 7,
  lifeSpread: 14,
  size: 1.1,
  sizeSpread: 0.7,
  speed: 9,
  speedSpread: 15,
  drag: 0.9,
  rot: 10,
  rotSpread: 75,
  gravity: -0.3,
  height: 5,
  colours: [2.6, 2.3, 1.6, 0, 2.3, 1.5, 0.6, 0, 1.4, 0.55, 0.1, 0, 0, 0, 0, 0],
};

/** A missile's puff: pale smoke, there at once, then hanging and thinning. */
export const PUFF: ParticleSystem = {
  ...DUST,
  count: 6,
  life: 16,
  lifeSpread: 22,
  size: 8,
  sizeSpread: 6,
  growth: 2.1,
  speed: 5,
  speedSpread: 5,
  drag: 0.76,
  rot: 10,
  rotSpread: 80,
  gravity: 0.05,
  colours: earth(1.5, 0.95, [0.85, 0.65, 0.4, 0.2, 0.08, 0]),
};

/** Fire that is out within some ten frames; r is how hot it is, over smoke of opacity a. */
export const FIREBURST: ParticleSystem = {
  shape: Shape.billow,
  count: 7,
  life: 9,
  lifeSpread: 8,
  size: 11,
  sizeSpread: 8,
  sizeMod: 0.85,
  growth: 3.2,
  speed: 3,
  speedSpread: 9,
  drag: 0.74,
  rot: 5,
  rotSpread: 85,
  height: 6,
  colours: [
    1.6, 0, 0, 0.95, 1.1, 0, 0, 0.9, 0.6, 0, 0, 0.8, 0.2, 0, 0, 0.55, 0, 0, 0, 0.3, 0, 0, 0, 0,
  ],
};

/** The dark smoke a wreck leaves, thin enough to see units through. */
export const SOOT: ParticleSystem = {
  shape: Shape.billow,
  smoke: true,
  count: 4,
  delay: 3,
  life: 26,
  lifeSpread: 26,
  size: 9,
  sizeSpread: 6,
  sizeMod: 0.9,
  growth: 2,
  speed: 3,
  speedSpread: 4,
  drag: 0.84,
  rot: 5,
  rotSpread: 50,
  gravity: 0.09,
  height: 8,
  colours: [0.2, 0, 0, 0, 0, 0, 0, 0.6, 0, 0, 0, 0.42, 0, 0, 0, 0.22, 0, 0, 0, 0.08, 0, 0, 0, 0],
};

/** Pieces of metal: how hot (r), how far through its life (g). */
export const CHIPS: ParticleSystem = {
  shape: Shape.chip,
  count: 16,
  life: 22,
  lifeSpread: 26,
  size: 1,
  sizeSpread: 1.8,
  speed: 5,
  speedSpread: 9,
  drag: 0.97,
  rot: 8,
  rotSpread: 62,
  gravity: -0.4,
  height: 6,
  colours: [1, 0, 0, 1, 0.45, 0.33, 0, 1, 0.1, 0.67, 0, 1, 0, 1, 0, 1],
};

/** The spot a laser leaves, glowing in its colour. */
export const HOT_SPOT: ParticleSystem = {
  shape: Shape.glow,
  adds: true,
  ground: true,
  tinted: true,
  count: 1,
  life: 12,
  size: 84,
  growth: -2,
  colours: [1, 1, 1, 0.8, 1, 0.6, 0.35, 0.3, 0.8, 0.25, 0.05, 0.08, 0, 0, 0, 0],
};
