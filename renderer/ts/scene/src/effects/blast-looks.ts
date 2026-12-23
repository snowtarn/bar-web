// How a large explosion looks, from what the interface carries about it: its
// weapon's kind and nuclear flag and the explosion's damage radius.
//
// BAR draws each explosion with the weapon's explosion generator (a CEG named
// in its definition: `newnuke` for a nuclear missile, `afusexpl` for an
// advanced fusion reactor, `shockwaveceg` for a commander, `fusexpl` and the
// generic building explosions below that). The interface does not carry the
// CEG's name, so the look is a rule on the kind, the nuclear flag and the
// radius, fitted to BAR's definitions:
// nuclear blasts look like `newnuke`; other blasts of at least 560 elmos like
// `afusexpl`, from 300 like `shockwaveceg`, from 150 like `fusexpl`; each is
// scaled by its radius over the radius of the explosion it was fitted to.
// Those of paralysing weapons have BAR's blue ones at any size (emp-blasts.ts).
// Under water every explosion that does damage is pale froth and bubbles (underwater-blasts.ts).
// Other smaller explosions, starburst rockets that are not nuclear (an anti-nuke's
// hit, a Juno's pulse) and missiles keep the plain flash.
//
// Each look is a short list of the CEG's particle systems (particle-systems.ts)
// with BAR's own numbers: the ones that make its picture (flashes, flares,
// fireballs, smoke and dust); sparks, shards and the systems drawn with
// BAR's randomdots texture (sparse specks) are left out.

import { ExplosionEventFlags, ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { DEBRIS_BURST } from "./debris-burst.ts";
import { EMP_HUGE, EMP_LARGE, EMP_SMALL } from "./emp-blasts.ts";
import { FLAME_HIT, LARGE, ORDINARY, ORDINARY_RADIUS, SMALL_HIT } from "./ordinary-blasts.ts";
import { type ParticleSystem, type Ready, ready, Shape, systemSpan } from "./particle-systems.ts";
import { isParalyser } from "./spark-looks.ts";
import { UNDERWATER_LARGE, UNDERWATER_SMALL } from "./underwater-blasts.ts";

export interface BlastLook {
  name: string;
  /** The damage radius the look was fitted at (blastScale). */
  radius: number;
  /** Its size grows with this power of the radius. */
  power: number;
  systems: readonly Ready<ParticleSystem>[];
  /** Frames until its last particle is gone. */
  span: number;
}

/** An explosion below this height is under water: BAR draws bubbles, not fire. */
export const UNDER_WATER = -10;

/** A flat flare lies at least this far above the explosion's centre (no flicker with the ground). */
const FLAT_LIFT = 4;

/** Flares and waves lower than this follow the ground, which would cut them off as soon as it rises. */
const LOW = 60;

const lyingAt = (height: number): Partial<ParticleSystem> => ({
  flat: true,
  ground: height < LOW,
  height: Math.max(height, FLAT_LIFT),
});

// BAR's colour maps, reused by several looks.
const FIREBALL = [
  0, 0, 0, 0, 1, 0.93, 0.7, 0.008, 0.9, 0.53, 0.21, 0.012, 0.7, 0.32, 0.04, 0.008, 0.6, 0.22, 0.01,
  0.007, 0.2, 0.06, 0.004, 0.006, 0, 0, 0, 0.01,
];
const FLAMES = [
  0, 0, 0, 0, 1, 0.95, 0.8, 0.02, 0.92, 0.67, 0.35, 0.015, 0.56, 0.23, 0.05, 0.01, 0.1, 0.04, 0.015,
  0.005, 0, 0, 0, 0.01,
];
const CLOUD_DUST = [
  0, 0, 0, 0.01, 0.028, 0.04, 0.02, 0.05, 0.065, 0.065, 0.055, 0.2, 0.043, 0.05, 0.03, 0.12, 0.0238,
  0.023, 0.021, 0.06, 0, 0, 0, 0.01,
];
// bigsmoketrails without its first step (0.9 0.63 0.26 0.4): BAR draws it as
// a flame streak along its direction, a round puff would be an orange ball.
const BIG_SMOKE = [
  0, 0, 0, 0, 0.07, 0.05, 0.05, 0.25, 0.07, 0.05, 0.05, 0.25, 0.07, 0.05, 0.05, 0.44, 0.05, 0.04,
  0.04, 0.25, 0.03, 0.03, 0.03, 0.15, 0, 0, 0, 0.01,
];
const SHOCK_RING = [
  0.9, 0.65, 0.35, 1, 1, 1, 1, 1, 0.85, 0.85, 0.85, 1, 0.45, 0.45, 0.45, 1, 0.35, 0.35, 0.35, 0.5,
  0, 0, 0, 0.01,
];
/** BAR's flashside1 texture is about this bright against flashside3. */
const FLASHSIDE1 = 0.45;
const dimmed = (colours: number[], k: number): number[] =>
  colours.map((c, i) => (i % 4 === 3 ? c : c * k));
const FIRE_GLOW = [0.4, 0.3, 0.055, 0.01, 0, 0, 0, 0];
const WHITE_FLASH = [1, 0.9, 0.75, 0.77, 0, 0, 0, 0.01];
const ORANGE_FLASH = [1, 0.7, 0.3, 0.45, 0, 0, 0, 0.01];

// A CSimpleGroundFlash: on the ground, BAR's groundflash texture.
const flash = (size: number, growth: number, life: number, colours: number[]): ParticleSystem => ({
  shape: Shape.flash,
  ground: true,
  adds: true,
  count: 1,
  life,
  size,
  growth,
  colours,
});

// BAR's groundflash_quick: the one ground flash of a large blast that only those in sight of it see.
const quickFlash = (
  size: number,
  growth: number,
  life: number,
  colours: number[],
): ParticleSystem => ({ ...flash(size, growth, life, colours), onlyInSight: true });

// A CBitmapMuzzleFlame pointing up with only a front texture (BAR's flares):
// the front square lies across its direction, so it is a flat glow at its
// height; its size is the square's half width. BAR's flares placed under the
// ground (hidden there by its depth test) are left out.
const flare = (
  size: number,
  growth: number,
  life: number,
  height: number,
  colours: number[],
): ParticleSystem => ({
  shape: Shape.flare,
  onlyInSight: true,
  count: 1,
  life,
  size,
  growth,
  ...lyingAt(height),
  colours,
});

// BAR's shockwavefirst and shockwavefast: CBitmapMuzzleFlames pointing up
// with the blastwave texture (a ring) in front, so a flat ring at its height,
// growing to size × (1 + growth) over its life.
const BLAST_WAVE = [
  0, 0, 0, 0, 1, 0.95, 0.8, 0.5, 0.9, 0.8, 0.7, 0.7, 0.8, 0.65, 0.4, 0.35, 0.1, 0.08, 0.04, 0.012,
  0.06, 0.04, 0.02, 0.006, 0, 0, 0, 0,
];
const blastWave = (size: number, growth: number, life: number, height: number): ParticleSystem => ({
  shape: Shape.ring,
  onlyInSight: true,
  count: 1,
  life,
  size,
  growth: (size * growth) / life,
  ...lyingAt(height),
  colours: BLAST_WAVE,
});

// A shock wave on the ground (BAR's barshockwave ground flash, an animation of
// a widening ring): a ring that grows past its size over its life.
const shockRing = (size: number, life: number, colours: number[]): ParticleSystem => ({
  shape: Shape.ring,
  onlyInSight: true,
  ground: true,
  adds: true,
  count: 1,
  life,
  size: size * 0.1,
  growth: (size * 1.6) / life,
  colours,
});

// A system a thinned blast leaves out (the low preset): the flashes and
// flares beyond the first, the waves, the glows, the flames beside the fireballs. Large quads over much of the
// picture, they cost fill time; the first ground flash and the fire stay.
const extra = (system: ParticleSystem): ParticleSystem => ({ ...system, extra: true });

// BAR's `newnuke` (effects/nukes.lua), at a nuclear missile's 640. The
// cloud is its `newnuke-floor`, which it spawns twice after 22 frames.
const NUKE: readonly ParticleSystem[] = [
  flash(1200, 0, 145, [1, 0.9, 0.75, 0.45, 0, 0, 0, 0.01]),
  extra(flash(900, -2, 250, ORANGE_FLASH)),
  extra(quickFlash(200, 18, 250, [1, 0.93, 0.75, 0.3, 0, 0, 0, 0.01])),
  extra(
    flare(
      3800,
      0,
      38,
      180,
      [1, 0.96, 0.8, 0.1, 0.8, 0.72, 0.6, 0.5, 0.35, 0.28, 0.18, 0.5, 0, 0, 0, 0],
    ),
  ),
  extra(
    flare(
      450,
      0.6,
      250,
      0,
      [1, 0.96, 0.8, 0.4, 0.8, 0.72, 0.6, 0.25, 0.35, 0.28, 0.18, 0.11, 0, 0, 0, 0.1],
    ),
  ),
  {
    shape: Shape.fire,
    count: 8,
    life: 52,
    lifeSpread: 34,
    size: 57,
    sizeSpread: 68,
    growth: 3.2,
    speed: 6,
    speedSpread: 2,
    drag: 0.96,
    rot: 45,
    gravity: 0.005,
    height: 60,
    colours: [
      0, 0, 0, 0, 1, 0.93, 0.7, 0.008, 0.9, 0.63, 0.26, 0.012, 0.7, 0.38, 0.04, 0.008, 0.15, 0.05,
      0.002, 0.005, 0.4, 0.2, 0.04, 0.008, 0, 0, 0, 0.01,
    ],
  },
  {
    shape: Shape.fire,
    count: 10,
    life: 60,
    lifeSpread: 20,
    size: 45,
    sizeSpread: 62,
    growth: 0.4,
    speed: 8,
    speedSpread: 8,
    drag: 0.96,
    rot: 45,
    gravity: -0.01,
    height: 15,
    colours: FLAMES,
    extra: true,
  },
  {
    shape: Shape.glow,
    extra: true,
    count: 5,
    life: 40,
    size: 128,
    sizeSpread: 64,
    growth: -0.2,
    speed: 3,
    drag: 0.9,
    rot: 65,
    height: 2,
    colours: FIRE_GLOW,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    onlyInSight: true,
    count: 5,
    life: 100,
    size: 170,
    sizeSpread: 25,
    growth: 1.3,
    speed: 2.5,
    speedSpread: 2.5,
    drag: 0.98,
    rot: 0,
    rotSpread: 45,
    height: 130,
    heightSpread: 50,
    spread: 50,
    colours: BIG_SMOKE,
  },
  {
    shape: Shape.puff,
    smoke: true,
    count: 35,
    life: 90,
    lifeSpread: 150,
    size: 66,
    sizeSpread: 40,
    growth: 0.15,
    speed: 0.3,
    speedSpread: 6,
    drag: 0.96,
    rot: 40,
    gravity: -0.01,
    height: 40,
    colours: [
      0, 0, 0, 0.01, 0.025, 0.02, 0.02, 0.05, 0.06, 0.055, 0.055, 0.16, 0.043, 0.04, 0.04, 0.11,
      0.0238, 0.022, 0.022, 0.06, 0, 0, 0, 0.01,
    ],
  },
  {
    shape: Shape.puff,
    smoke: true,
    count: 4,
    life: 130,
    lifeSpread: 55,
    size: 60,
    sizeSpread: 60,
    growth: 1.6,
    speed: 16,
    speedSpread: 8,
    drag: 0.92,
    rot: 90,
    height: 25,
    heightSpread: 50,
    spread: 20,
    colours: [0, 0, 0, 0, 0.36, 0.32, 0.28, 0.4, 0, 0, 0, 0.01],
  },
  {
    shape: Shape.puff,
    smoke: true,
    count: 8,
    delay: 22,
    life: 130,
    lifeSpread: 120,
    size: 150,
    sizeSpread: 180,
    growth: 1.05,
    speed: 13,
    speedSpread: 14,
    drag: 0.86,
    rot: 55,
    rotSpread: 25,
    gravity: 0.03,
    height: 50,
    colours: [
      0.9, 0.66, 0.4, 0.45, 0.18, 0.15, 0.11, 0.6, 0.13, 0.12, 0.1, 0.54, 0.11, 0.1, 0.093, 0.32, 0,
      0, 0, 0.01,
    ],
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 8,
    delay: 22,
    life: 90,
    lifeSpread: 130,
    size: 40,
    sizeSpread: 100,
    growth: 1.5,
    speed: 13,
    speedSpread: 16,
    drag: 0.88,
    rot: 95,
    rotSpread: 10,
    gravity: 0.045,
    height: 95,
    heightSpread: 40,
    spread: 70,
    colours: [
      0, 0, 0, 0.01, 0.2, 0.16, 0.14, 0.46, 0.32, 0.244, 0.12, 0.3, 0.24, 0.2, 0.16, 0.4, 0.22,
      0.18, 0.14, 0.45, 0.2, 0.16, 0.14, 0.4, 0.18, 0.12, 0.1, 0.32, 0.12, 0.1, 0.06, 0.27, 0.065,
      0.048, 0.037, 0.21, 0.045, 0.035, 0.03, 0.18, 0.05, 0.04, 0.035, 0.13, 0, 0, 0, 0.01,
    ],
  },
];

// BAR's `afusexpl` (effects/custom_explosions.lua), at an advanced fusion reactor's 640.
const AFUS: readonly ParticleSystem[] = [
  flash(170, 5, 80, WHITE_FLASH),
  extra(flash(50, 12, 80, ORANGE_FLASH)),
  extra(quickFlash(80, 28, 60, [1, 0.93, 0.75, 0.3, 0, 0, 0, 0.01])),
  extra(blastWave(8, 29, 32, 0)),
  extra(blastWave(4.8, 47, 12, 0)),
  extra(flare(1200, 0.4, 8, 0, [0.7, 0.68, 0.48, 0.5, 0.3, 0.25, 0.2, 0.5, 0, 0, 0, 0])),
  extra(
    flare(
      380,
      0.4,
      130,
      0,
      [
        1, 0.94, 0.8, 0.95, 0.82, 0.7, 0.6, 0.21, 0.37, 0.24, 0.18, 0.12, 0.13, 0.1, 0.08, 0.06, 0,
        0, 0, 0.1,
      ],
    ),
  ),
  {
    // flameandsmoke: BARFlame02, an animation whose frames fill little of their square
    shape: Shape.puff,
    count: 3,
    life: 78,
    lifeSpread: 35,
    size: 180,
    sizeSpread: 60,
    growth: 5.1,
    speed: 12.4,
    speedSpread: 12.2,
    drag: 0.88,
    rot: 45,
    gravity: 0.13,
    height: 40,
    colours: [
      1, 0.9, 0.7, 1, 0.89, 0.58, 0.35, 0.85, 0.22, 0.16, 0.13, 0.73, 0.16, 0.12, 0.1, 0.62, 0.09,
      0.08, 0.07, 0.5, 0.022, 0.022, 0.022, 0.3, 0.01, 0.01, 0.01, 0.15, 0, 0, 0, 0.01,
    ],
  },
  {
    shape: Shape.fire,
    count: 11,
    life: 28,
    lifeSpread: 14,
    size: 25,
    sizeSpread: 32,
    growth: -0.1,
    speed: 7,
    speedSpread: 7,
    drag: 0.94,
    rot: 45,
    gravity: 0.01,
    height: 15,
    colours: FLAMES,
    extra: true,
  },
  {
    shape: Shape.fire,
    count: 6,
    life: 30,
    lifeSpread: 20,
    size: 22,
    sizeSpread: 26,
    growth: 2.2,
    speed: 6,
    speedSpread: 7,
    drag: 0.92,
    rot: 45,
    gravity: 0.01,
    height: 60,
    colours: FIREBALL,
  },
  {
    shape: Shape.fire,
    count: 5,
    life: 30,
    size: 100,
    sizeSpread: 64,
    growth: -0.2,
    speed: 3,
    drag: 0.9,
    rot: 65,
    height: 2,
    colours: FIRE_GLOW,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 25,
    life: 70,
    lifeSpread: 120,
    size: 44,
    sizeSpread: 40,
    growth: 0.15,
    speed: 0.3,
    speedSpread: 5,
    drag: 0.95,
    rot: 40,
    gravity: -0.01,
    height: 40,
    colours: CLOUD_DUST,
  },
];

// The commander's lasting cloud: its `newcomnuke-floor` (effects/commander_explosion.lua), spawned three times.
const COMMANDER_SMOKE = [
  0, 0, 0, 0.01, 0.2, 0.14, 0.08, 0.01, 0.16, 0.12, 0.06, 0.15, 0.12, 0.1, 0.08, 0.38, 0.11, 0.09,
  0.07, 0.3, 0.1, 0.08, 0.07, 0.24, 0.09, 0.065, 0.055, 0.22, 0.08, 0.06, 0.045, 0.2, 0.065, 0.048,
  0.037, 0.18, 0.045, 0.035, 0.03, 0.16, 0.05, 0.04, 0.035, 0.1, 0.038, 0.029, 0.022, 0.1, 0.026,
  0.02, 0.017, 0.05, 0.023, 0.018, 0.016, 0.05, 0, 0, 0, 0.01,
];
const COMMANDER_PUFFS = [
  0, 0, 0, 0.01, 0.13, 0.1, 0.07, 0.05, 0.2, 0.14, 0.08, 0.04, 0.3, 0.22, 0.1, 0.2, 0.22, 0.18,
  0.17, 0.55, 0.2, 0.16, 0.14, 0.5, 0.17, 0.13, 0.13, 0.42, 0.12, 0.1, 0.1, 0.36, 0.13, 0.1, 0.1,
  0.3, 0.11, 0.09, 0.09, 0.24, 0.1, 0.07, 0.07, 0.16, 0, 0, 0, 0.01,
];
/** BAR's dirt texture is about this much brighter than its bigexplosmoke. */
const DIRT_TEXTURE = 2.2;
const COMMANDER_CLOUD: readonly ParticleSystem[] = [
  {
    shape: Shape.smoke,
    smoke: true,
    count: 21,
    life: 155,
    lifeSpread: 125,
    size: 18,
    sizeSpread: 22,
    growth: 1.03,
    speed: 13,
    speedSpread: 8,
    drag: 0.89,
    rot: 94,
    gravity: 0.08,
    height: 160,
    heightSpread: 20,
    spread: 40,
    colours: dimmed(COMMANDER_SMOKE, DIRT_TEXTURE),
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 24,
    life: 165,
    lifeSpread: 115,
    size: 15,
    sizeSpread: 24,
    growth: 1.01,
    speed: 11,
    speedSpread: 12,
    drag: 0.91,
    rot: 120,
    gravity: 0.08,
    height: 160,
    heightSpread: 20,
    spread: 40,
    colours: [0, 0, 0, 0, ...COMMANDER_SMOKE],
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 6,
    life: 130,
    lifeSpread: 115,
    size: 32,
    sizeSpread: 95,
    growth: 1.01,
    speed: 11,
    speedSpread: 12,
    drag: 0.88,
    rot: 95,
    gravity: 0.065,
    height: 140,
    heightSpread: 20,
    spread: 40,
    colours: COMMANDER_PUFFS,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 8,
    life: 140,
    lifeSpread: 60,
    size: 18,
    sizeSpread: 25,
    growth: 1.6,
    speed: 6,
    speedSpread: 6,
    drag: 0.94,
    rot: 90,
    gravity: 0.07,
    height: 100,
    colours: [0, 0, 0, 0.05, 0.08, 0.07, 0.06, 0.2, 0.08, 0.07, 0.06, 0.2, 0, 0, 0, 0],
  },
];

// BAR's `shockwaveceg` (effects/newshockwave.lua), at a commander's 350.
const COMMANDER: readonly ParticleSystem[] = [
  flash(950, 0, 90, [1, 0.9, 0.75, 0.45, 0, 0, 0, 0.01]),
  extra(flash(700, -1, 80, ORANGE_FLASH)),
  extra(quickFlash(50, 2, 30, [1, 0.93, 0.75, 0.2, 0.3, 0.2, 0.15, 0.06, 0, 0, 0, 0.01])),
  extra(shockRing(450, 70, SHOCK_RING)),
  extra(flare(2800, 0.4, 16, 180, [1, 0.96, 0.8, 0.4, 0.35, 0.28, 0.18, 0.1, 0, 0, 0, 0.01])),
  {
    shape: Shape.fire,
    count: 5,
    life: 45,
    lifeSpread: 15,
    size: 30,
    sizeSpread: 26,
    growth: 3.2,
    speed: 6,
    speedSpread: 7,
    drag: 0.93,
    rot: 45,
    gravity: -0.008,
    height: 60,
    colours: dimmed(FIREBALL, FLASHSIDE1),
  },
  {
    shape: Shape.glow,
    extra: true,
    count: 5,
    life: 40,
    size: 128,
    sizeSpread: 64,
    growth: -0.2,
    speed: 3,
    drag: 0.9,
    rot: 65,
    height: 2,
    colours: FIRE_GLOW,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    onlyInSight: true,
    count: 6,
    life: 95,
    lifeSpread: 30,
    size: 120,
    sizeSpread: 25,
    growth: 1.2,
    speed: 2.5,
    speedSpread: 2.5,
    drag: 0.98,
    rotSpread: 45,
    height: 110,
    heightSpread: 60,
    spread: 50,
    colours: BIG_SMOKE,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 35,
    life: 90,
    lifeSpread: 150,
    size: 66,
    sizeSpread: 40,
    growth: 0.15,
    speed: 0.3,
    speedSpread: 6,
    drag: 0.96,
    rot: 40,
    gravity: -0.01,
    height: 40,
    colours: [
      0, 0, 0, 0.01, 0.028, 0.04, 0.02, 0.05, 0.065, 0.065, 0.055, 0.2, 0.043, 0.05, 0.03, 0.12,
      0.0238, 0.023, 0.021, 0.06, 0, 0, 0, 0.01,
    ],
  },
  ...COMMANDER_CLOUD,
];

// BAR's `fusexpl` (effects/custom_explosions.lua), at a fusion reactor's 240.
const FUSION: readonly ParticleSystem[] = [
  flash(110, 0, 80, WHITE_FLASH),
  extra(flash(80, 12, 65, ORANGE_FLASH)),
  extra(quickFlash(80, 32, 45, [1, 0.93, 0.75, 0.3, 0.5, 0.46, 0.32, 0.05, 0, 0, 0, 0.01])),
  extra(blastWave(7, 29, 30, 25)),
  extra(blastWave(4.5, 45, 11, 45)),
  extra(flare(300, 0.6, 7, 180, [0.9, 0.84, 0.7, 0.5, 0.35, 0.28, 0.18, 0.5, 0, 0, 0, 0])),
  {
    shape: Shape.fire,
    count: 8,
    life: 26,
    lifeSpread: 12,
    size: 12,
    sizeSpread: 28,
    growth: -0.4,
    speed: 6,
    speedSpread: 7,
    drag: 0.9,
    rot: 45,
    gravity: -0.01,
    height: 15,
    colours: FLAMES,
    extra: true,
  },
  {
    shape: Shape.fire,
    count: 7,
    life: 30,
    lifeSpread: 20,
    size: 15,
    sizeSpread: 24,
    growth: 2.1,
    speed: 6,
    speedSpread: 7,
    drag: 0.9,
    rot: 45,
    gravity: 0.01,
    height: 60,
    colours: FIREBALL,
  },
  {
    shape: Shape.fire,
    count: 5,
    life: 30,
    size: 100,
    sizeSpread: 64,
    growth: -0.2,
    speed: 3,
    drag: 0.9,
    rot: 65,
    height: 2,
    colours: FIRE_GLOW,
  },
  {
    shape: Shape.smoke,
    smoke: true,
    count: 25,
    life: 70,
    lifeSpread: 120,
    size: 44,
    sizeSpread: 40,
    growth: 0.15,
    speed: 0.3,
    speedSpread: 5,
    drag: 0.95,
    rot: 40,
    gravity: -0.01,
    height: 40,
    colours: CLOUD_DUST,
  },
];

const look = (
  name: string,
  radius: number,
  systems: readonly ParticleSystem[],
  power = 1,
): BlastLook => ({
  name,
  radius,
  power,
  systems: systems.map(ready),
  span: Math.max(...systems.map(systemSpan)),
});

/** The looks, by index (a blast keeps its look's index). */
export const BLAST_LOOKS: readonly BlastLook[] = [
  look("nuke", 640, NUKE),
  look("advanced fusion", 640, AFUS),
  look("commander", 350, COMMANDER),
  look("fusion", 240, FUSION),
  look("small EMP", 75, EMP_SMALL),
  look("large EMP", 100, EMP_LARGE),
  look("huge EMP", 156, EMP_HUGE),
  look("landing debris", 1, DEBRIS_BURST),
  look("small under water", 16, UNDERWATER_SMALL, 0.5),
  look("large under water", 170, UNDERWATER_LARGE, 0.5),
  look("ordinary", ORDINARY_RADIUS, ORDINARY, 0.8),
  look("small hit", ORDINARY_RADIUS, SMALL_HIT, 0.75),
  look("flame hit", ORDINARY_RADIUS, FLAME_HIT, 0.6),
  look("large", ORDINARY_RADIUS, LARGE, 0.75),
];

export const BlastLookIndex = {
  nuke: 0,
  afus: 1,
  commander: 2,
  fusion: 3,
  smallEmp: 4,
  largeEmp: 5,
  hugeEmp: 6,
  debris: 7,
  smallUnderwater: 8,
  largeUnderwater: 9,
  ordinary: 10, // and the two after it (ordinary-blasts.ts ordinaryLook)
  large: 13,
} as const;

/** From these damage radii (elmos) an explosion that is not nuclear is drawn as a blast. */
export const BLAST_RADIUS = { afus: 560, commander: 300, fusion: 150 } as const;

/** From these damage radii (elmos) a paralysing explosion has the larger looks. */
const EMP_RADIUS = { large: 90, huge: 140 } as const;

// Paralysing explosions of any size have looks of their own; beams have none, only their sparks.
const isEmpBlast = (def: WeaponDefInfo | undefined): boolean =>
  def?.present === true && !def.harmless && def.kind !== ShotKind.Beam && isParalyser(def);

function empBlast(radius: number): number {
  if (radius >= EMP_RADIUS.huge) return BlastLookIndex.hugeEmp;
  return radius >= EMP_RADIUS.large ? BlastLookIndex.largeEmp : BlastLookIndex.smallEmp;
}

/** From this damage radius (elmos) an explosion under water has the larger look. */
const LARGE_UNDER_WATER = 90;

// A torpedo is under water also where it hits a ship's hull at the surface.
function isUnderWater(def: WeaponDefInfo, y: number): boolean {
  return y < UNDER_WATER || (def.kind === ShotKind.Torpedo && y < 0);
}

function underwaterBlast(def: WeaponDefInfo, radius: number): number {
  if (def.harmless || def.kind === ShotKind.Beam) return -1;
  return radius < LARGE_UNDER_WATER
    ? BlastLookIndex.smallUnderwater
    : BlastLookIndex.largeUnderwater;
}

/** How many times its look's own size a blast with damage radius `radius` is. */
export function blastScale(look: number, radius: number): number {
  const { radius: fitted, power } = BLAST_LOOKS[look] as BlastLook;
  return (radius / fitted) ** power;
}

/** The look of an explosion of weapon `def` with damage radius `radius` at height `y`, or -1 (a plain flash). */
export function blastLook(def: WeaponDefInfo | undefined, radius: number, y: number): number {
  if (def?.present && isUnderWater(def, y)) return underwaterBlast(def, radius);
  if (radius < blastRadiusOf(def)) return -1;
  if (isEmpBlast(def)) return empBlast(radius);
  if (def?.nuclear && radius >= BLAST_RADIUS.commander) return BlastLookIndex.nuke;
  if (radius >= BLAST_RADIUS.afus) return BlastLookIndex.afus;
  if (radius >= BLAST_RADIUS.commander) return BlastLookIndex.commander;
  return BlastLookIndex.fusion;
}

/**
 * The smallest damage radius at which weapon `def`'s explosions over water are blasts
 * (Infinity: never; 0: always, for a paralysing one): not for harmless weapons, missiles or starburst rockets
 * that are not nuclear.
 */
export function blastRadiusOf(def: WeaponDefInfo | undefined): number {
  if (isEmpBlast(def)) return 0;
  if (!def?.present || def.harmless || def.kind === ShotKind.Missile)
    return Number.POSITIVE_INFINITY;
  if (def.kind === ShotKind.Starburst && !def.nuclear) return Number.POSITIVE_INFINITY;
  return BLAST_RADIUS.fusion;
}

/**
 * The weapons besides the nuclear ones whose explosion generator's systems are mostly
 * `alwaysvisible` in BAR (newnuke, afusexpl, fusexpl, shockwaveceg and their variants):
 * their blasts show through the fog of war. The generic building and unit explosions do not.
 */
const SEEN_BY_ALL = new Set([
  "commanderexplosion",
  "oldcommanderexplosion",
  "advancedfusionexplosion",
  "advancedfusionexplosionselfd",
  "advgeo",
  "customfusionexplo",
  "nukebuildingselfd",
  "nukesub",
  "fusionexplosion",
  "fusionexplosionselfd",
  "minifusionexplosion",
  "korgexplosion",
  "korgexplosionselfd",
  "corsktlselfd",
  "juggernautselfd",
  "corgolt4_corlevlr_weapon",
  "corves_corlevlr_weapon",
  "crawl_blastsmlscavboss",
  "scavcombossexplo",
  "scavcomexplosion",
  "mistexploxl",
  "mistexploxxl",
  "meteor_weapon",
  "queen_death",
  "dodo_death1",
]);

/**
 * Whether BAR has all players see a blast of weapon `def`, in their sight or not: as its event's
 * `flags` say, or by the weapon in older recordings, which do not know its damage either.
 */
export function seenByAll(def: WeaponDefInfo | undefined, flags: number): boolean {
  if (def === undefined || def.damage > 0) return (flags & ExplosionEventFlags.SeenByAll) !== 0;
  return def.nuclear || SEEN_BY_ALL.has(def.name);
}
