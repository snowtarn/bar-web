// The small burst where a piece of a dying unit lands: BAR's genericshellexplosion-debris
// (effects/genericshellexplosion.lua), which its Debris Explosions gadget puts there, as particle systems.

import { type ParticleSystem, Shape } from "./particle-systems.ts";

export const DEBRIS_BURST: readonly ParticleSystem[] = [
  {
    shape: Shape.flash,
    ground: true,
    adds: true,
    count: 1,
    life: 9,
    size: 13,
    growth: -0.5,
    colours: [1, 0.6, 0.25, 0.2, 0, 0, 0, 0.01],
  },
  {
    shape: Shape.fire,
    count: 3,
    life: 6,
    lifeSpread: 5,
    size: 0.44,
    sizeSpread: 0.6,
    growth: 0.2,
    sizeMod: 1.1,
    speed: 0.35,
    speedSpread: 1.1,
    drag: 0.77,
    rot: 45,
    rotSpread: 32,
    gravity: -0.01,
    height: 4,
    colours: [
      0, 0, 0, 0, 1, 0.77, 0.44, 0.06, 0.75, 0.38, 0.14, 0.045, 0.55, 0.22, 0.04, 0.02, 0, 0, 0, 0,
    ],
  },
  {
    shape: Shape.puff,
    smoke: true,
    count: 2,
    life: 7,
    lifeSpread: 10,
    size: 4,
    sizeSpread: 2.2,
    growth: 1,
    speed: 0.5,
    speedSpread: 1.2,
    drag: 0.8,
    rot: 35,
    rotSpread: 40,
    gravity: 0.014,
    spread: 1,
    colours: [
      1, 0.66, 0.45, 0.2, 0.4, 0.2, 0.14, 0.5, 0.21, 0.16, 0.11, 0.42, 0.15, 0.12, 0.09, 0.33, 0.1,
      0.095, 0.088, 0.26, 0.07, 0.065, 0.058, 0.15, 0, 0, 0, 0.01,
    ],
  },
];
