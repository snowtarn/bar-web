// How paralysing (EMP) weapons explode: BAR's genericshellexplosion-small-, -large- and
// -huge-lightning (effects/genericshellexplosion-lightning.lua) as particle systems. The arcs in
// them are the sparks' (sparks.ts); here are the flash, the wave and the pale dust.
//
// BAR's textures for these are blue in themselves, a white middle in a deep blue rim, so each is two
// systems: a glow for its middle and a wider, bluer one for its rim.

import { type ParticleSystem, Shape } from "./particle-systems.ts";

type Rgb = readonly [number, number, number];

const PALE: Rgb = [0.75, 0.85, 1];
const DEEP: Rgb = [0.07, 0.17, 0.95];

// The engine's CHeatCloudProjectile: one square that widens steadily and fades to nothing.
const heat = (
  shape: Shape,
  colour: Rgb,
  {
    strength,
    life,
    size,
    growth,
  }: { strength: number; life: number; size: number; growth: number },
): ParticleSystem => ({
  shape,
  count: 1,
  life,
  size,
  growth,
  height: 5,
  colours: [...colour.map((c) => c * strength), 0, 0, 0, 0, 0],
});

const groundFlash = (size: number, life: number, strength: number): ParticleSystem => ({
  shape: Shape.flash,
  ground: true,
  adds: true,
  count: 1,
  life,
  size,
  colours: [0.1, 0.4, 1, strength, 0, 0, 0, 0],
});

const WAVE = [
  0, 0, 0, 0, 0.45, 0.45, 0.95, 0.18, 0.4, 0.4, 0.98, 0.35, 0.25, 0.25, 0.7, 0.25, 0.1, 0.1, 0.3,
  0.01, 0.05, 0.05, 0.1, 0, 0, 0, 0, 0,
];
// The ring that runs outwards to `reach`.
const wave = (reach: number, life: number): ParticleSystem => ({
  shape: Shape.ring,
  ground: true,
  extra: true,
  count: 1,
  life,
  size: reach * 0.1,
  growth: (reach * 0.9) / life,
  colours: WAVE,
});

/** At the damage radius 75 of a Shockwave's shells. */
export const EMP_SMALL: readonly ParticleSystem[] = [
  groundFlash(50, 20, 0.25),
  heat(Shape.fire, DEEP, { strength: 0.8, life: 6, size: 6, growth: 8 }),
  heat(Shape.glow, PALE, { strength: 1, life: 6, size: 8, growth: 4 }),
];

/** At the 100 of a Stiletto's bombs. */
export const EMP_LARGE: readonly ParticleSystem[] = [
  groundFlash(110, 14, 0.3),
  heat(Shape.fire, DEEP, { strength: 1, life: 9, size: 16, growth: 9 }),
  heat(Shape.glow, PALE, { strength: 1.1, life: 8, size: 16, growth: 8 }),
  wave(74, 9),
];

/** At the 156 of an EMP missile. */
export const EMP_HUGE: readonly ParticleSystem[] = [
  groundFlash(190, 26, 0.4),
  heat(Shape.fire, DEEP, { strength: 1.1, life: 17, size: 12, growth: 13 }),
  heat(Shape.fire, PALE, { strength: 0.6, life: 6, size: 8, growth: 18 }),
  heat(Shape.glow, PALE, { strength: 1.2, life: 17, size: 24, growth: 10 }),
  wave(182, 21),
  {
    shape: Shape.puff,
    smoke: true,
    count: 9,
    life: 70,
    lifeSpread: 80,
    size: 45,
    sizeSpread: 90,
    growth: 0.2,
    speed: 3,
    speedSpread: 5,
    drag: 0.88,
    rot: 75,
    rotSpread: 15,
    gravity: 0.015,
    height: 60,
    heightSpread: 40,
    colours: [0, 0, 0, 0.01, 0.17, 0.17, 0.35, 0.1, 0, 0, 0, 0],
  },
];
