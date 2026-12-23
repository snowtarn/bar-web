// The cloud a nuclear missile leaves at its silo and the puffs along its
// vertical rise, from what the interface carries about its weapon.
//
// BAR draws them with its gadget gfx_projectile_effects.lua: for a starburst
// rocket with a known trail tag it spawns, every frame while the rocket is
// low, a liftoff CEG on the ground below it (every frame up to one height,
// every other frame up to a second) and a liftoff fire CEG (likewise), and a
// trail CEG at the rocket during its rise. The tag is not in the interface,
// so the look is a rule on the nuclear flag and the size: nuclear missiles
// (NUKETRAIL) from size 20 get BAR's huge liftoff and the nuke's trail puffs;
// smaller nuclear ones (a tactical nuke) the large liftoff and the cruise
// missile's puffs. Other starburst rockets get none here.
import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { type ParticleSystem, type Ready, ready, Shape, systemSpan } from "./particle-systems.ts";

/** What a launch emits each frame while low: on the ground below the rocket. */
export interface GroundEmission {
  systems: readonly Ready<ParticleSystem>[];
  /** Above the ground at launch: every frame up to `every`, every other frame up to `odd`. */
  every: number;
  odd: number;
}

export interface LaunchLook {
  name: string;
  /** Emitted on the ground (BAR adds `ground` to the height of the ground at launch). */
  ground: number;
  dust: GroundEmission;
  fire: GroundEmission;
  /** Emitted at the rocket each frame of its vertical rise, backwards along its motion. */
  puffs: readonly Ready<ParticleSystem>[];
  /** Frames a particle of each part lives at most. */
  dustSpan: number;
  fireSpan: number;
  puffSpan: number;
}

/** A nuclear starburst rocket of at least this size is a nuclear missile (else a tactical one). */
export const NUKE_SIZE = 20;

const LIFTOFF_FIRE = [0.55, 0.36, 0.22, 0.06, 0.3, 0.11, 0.02, 0.03, 0, 0, 0, 0.01];
const INNER_SMOKE = [
  1, 0.66, 0.4, 0.35, 0.5, 0.3, 0.14, 0.45, 0.27, 0.19, 0.13, 0.4, 0.19, 0.16, 0.14, 0.35, 0.1,
  0.095, 0.088, 0.25, 0.07, 0.065, 0.058, 0.17, 0, 0, 0, 0.01,
];
const GROUND_DUST = [0.07, 0.07, 0.07, 0.13, 0, 0, 0, 0];
const SMOKE_AND_FIRE = [
  0.7, 0.6, 0.45, 0.2, 0.44, 0.33, 0.06, 0.2, 0.34, 0.15, 0, 0.15, 0.09, 0.025, 0, 0.11, 0.015,
  0.01, 0, 0.05, 0, 0, 0, 0.01,
];

// BAR's missilegroundhuge-liftoff, -liftoff-fire and nuketrail-starburst (effects/missiletrail.lua).
const HUGE: LaunchParts = {
  name: "nuclear missile",
  ground: 0,
  dust: {
    every: 120,
    odd: 180,
    systems: [
      {
        shape: Shape.smoke,
        smoke: true,
        count: 6,
        life: 22,
        lifeSpread: 140,
        size: 20,
        sizeSpread: 8,
        growth: 0.18,
        speed: 2.2,
        speedSpread: 7,
        drag: 0.94,
        rot: 90,
        rotSpread: -2,
        gravity: 0.01,
        height: 40,
        colours: GROUND_DUST,
      },
      {
        shape: Shape.soft,
        smoke: true,
        count: 2,
        life: 20,
        lifeSpread: 20,
        size: 50,
        sizeSpread: 50,
        growth: 0.3,
        speed: 3.5,
        speedSpread: 7,
        drag: 0.75,
        rot: 33,
        rotSpread: 50,
        gravity: 0.02,
        height: 24,
        colours: INNER_SMOKE,
      },
    ],
  },
  fire: {
    every: 60,
    odd: 150,
    systems: [
      {
        shape: Shape.fire,
        count: 4,
        life: 7,
        lifeSpread: 10,
        size: 14,
        sizeSpread: 14,
        growth: 0.6,
        speed: 4.5,
        speedSpread: 12.5,
        drag: 0.82,
        rot: 77,
        rotSpread: 16,
        gravity: 0.25,
        height: 28,
        colours: LIFTOFF_FIRE,
      },
    ],
  },
  puffs: [
    {
      shape: Shape.fire,
      count: 2,
      life: 9,
      lifeSpread: 5,
      size: 9,
      sizeSpread: 6.5,
      growth: -0.52,
      speed: 8,
      speedSpread: 16,
      rot: 180,
      rotSpread: 5.5,
      gravity: 0.01,
      colours: SMOKE_AND_FIRE,
    },
    {
      shape: Shape.smoke,
      smoke: true,
      count: 1,
      life: 70,
      lifeSpread: 40,
      size: 9,
      sizeSpread: 9,
      growth: 0.1,
      speed: 1.7,
      speedSpread: 3,
      drag: 0.85,
      rot: 90,
      gravity: 0.05,
      height: 1,
      colours: [
        0.027, 0.024, 0.022, 0.08, 0.06, 0.058, 0.055, 0.07, 0.02, 0.02, 0.02, 0.025, 0, 0, 0, 0,
      ],
    },
  ],
};

// BAR's missilegroundlarge-liftoff, -liftoff-fire and cruisemissiletrail-starburst.
const LARGE: LaunchParts = {
  name: "tactical nuclear missile",
  ground: 15,
  dust: {
    every: 90,
    odd: 166,
    systems: [
      {
        shape: Shape.smoke,
        smoke: true,
        count: 4,
        life: 18,
        lifeSpread: 130,
        size: 10,
        sizeSpread: 3.5,
        growth: 0.18,
        speed: 2,
        speedSpread: 4.7,
        drag: 0.94,
        rot: 90,
        gravity: 0.01,
        height: 27,
        colours: GROUND_DUST,
      },
      {
        shape: Shape.soft,
        smoke: true,
        count: 1,
        life: 15,
        lifeSpread: 15,
        size: 36,
        sizeSpread: 36,
        growth: 0.3,
        speed: 2.5,
        speedSpread: 5.5,
        drag: 0.75,
        rot: 33,
        rotSpread: 50,
        gravity: 0.02,
        height: 20,
        colours: INNER_SMOKE,
      },
    ],
  },
  fire: {
    every: 55,
    odd: 120,
    systems: [
      {
        shape: Shape.fire,
        count: 3,
        life: 7,
        lifeSpread: 9,
        size: 8,
        sizeSpread: 9,
        growth: 0.3,
        speed: 2.5,
        speedSpread: 7.5,
        drag: 0.82,
        rot: 77,
        gravity: 0.22,
        height: 23,
        colours: LIFTOFF_FIRE,
      },
    ],
  },
  puffs: [
    {
      shape: Shape.fire,
      count: 3,
      life: 7,
      lifeSpread: 3,
      size: 6.5,
      sizeSpread: 4,
      growth: -0.5,
      speed: 5,
      speedSpread: 15,
      rot: 180,
      gravity: 0.01,
      colours: SMOKE_AND_FIRE,
    },
    {
      shape: Shape.smoke,
      smoke: true,
      count: 1,
      life: 31,
      lifeSpread: 13,
      size: 6,
      sizeSpread: 3.5,
      growth: 0.15,
      speed: 5,
      speedSpread: 10,
      drag: 0.92,
      rot: 180,
      gravity: -0.03,
      height: 1,
      colours: [
        0.03, 0.03, 0.03, 0.12, 0.07, 0.07, 0.07, 0.3, 0.11, 0.11, 0.11, 0.25, 0.06, 0.06, 0.06,
        0.17, 0.035, 0.035, 0.035, 0.09, 0, 0, 0, 0.01,
      ],
    },
  ],
};

const spanOf = (systems: readonly ParticleSystem[]): number =>
  Math.max(0, ...systems.map(systemSpan));

/** A launch look as written here: its systems without the fields that change nothing. */
interface LaunchParts {
  name: string;
  ground: number;
  dust: GroundParts;
  fire: GroundParts;
  puffs: readonly ParticleSystem[];
}
type GroundParts = Omit<GroundEmission, "systems"> & { systems: readonly ParticleSystem[] };

const emission = (parts: GroundParts): GroundEmission => ({
  ...parts,
  systems: parts.systems.map(ready),
});

const look = (parts: LaunchParts): LaunchLook => ({
  ...parts,
  dust: emission(parts.dust),
  fire: emission(parts.fire),
  puffs: parts.puffs.map(ready),
  dustSpan: spanOf(parts.dust.systems),
  fireSpan: spanOf(parts.fire.systems),
  puffSpan: spanOf(parts.puffs),
});

/** The looks, by index (a launch keeps its look's index). */
export const LAUNCH_LOOKS: readonly LaunchLook[] = [look(HUGE), look(LARGE)];

/** The launch look of weapon `def`'s rockets, or -1 (none). */
export function launchLook(def: WeaponDefInfo | undefined): number {
  if (!def?.present || def.kind !== ShotKind.Starburst || !def.nuclear) return -1;
  return def.size >= NUKE_SIZE ? 0 : 1;
}

/** Whether emission frame `frame` emits at `height` above the ground, by `emission`'s heights. */
export function emitsAt(emission: GroundEmission, height: number, frame: number): boolean {
  return height <= emission.every || (height <= emission.odd && frame % 2 === 1);
}
