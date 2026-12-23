// Which splash BAR shows where a shot goes off at the water's surface (luarules/gadgets/
// gfx_watersplash.lua), and its eight splashes (effects/splash.lua): for each the systems that make
// its picture, with BAR's own numbers. A splash is chosen by the weapon's damage and area.
//
// The interface has no damage: it is read back from the weapon's size, as for the lights
// (light-looks.ts).

import { ShotKind } from "../reader/layout.ts";
import type { WeaponDefInfo } from "../reader/records.ts";
import { damageOf } from "./light-looks.ts";
import { systemSpan } from "./particle-systems.ts";
import {
  Lie,
  type ReadyWater,
  readyWater,
  WaterShape,
  type WaterSystem,
} from "./water-particles.ts";

export interface SplashLook {
  name: string;
  /** BAR has all players see it, in their sight or not. */
  forAll: boolean;
  systems: readonly ReadyWater[];
  /** Frames until its last particle is gone. */
  span: number;
  /** How far it reaches, in elmos. */
  reach: number;
}

/** A start value and the random share added to it. */
type Spread = readonly [least: number, spread: number];

const FOAM = [0.6, 0.61, 0.63, 0.013, 0.4, 0.41, 0.43, 0.01, 0.1, 0.1, 0.1, 0.006, 0, 0, 0, 0.01];
const SPRAY = [0.6, 0.6, 0.63, 0.009, 0.4, 0.4, 0.43, 0.013, 0.1, 0.1, 0.1, 0.006, 0, 0, 0, 0.01];
const THIN_SPRAY = [
  0.3, 0.3, 0.32, 0.008, 0.4, 0.4, 0.43, 0.013, 0.1, 0.1, 0.1, 0.006, 0, 0, 0, 0.01,
];
const WAVES = [
  0, 0, 0, 0, 0.4, 0.4, 0.4, 0.013, 0.3, 0.3, 0.3, 0.008, 0.1, 0.1, 0.1, 0.006, 0, 0, 0, 0.01,
];
const STREAKS = [0.44, 0.44, 0.48, 0.015, 0.3, 0.31, 0.35, 0.01, 0, 0, 0, 0.005];
const LACE = [0, 0, 0, 0, 0.65, 0.65, 0.65, 0.85, 0.15, 0.15, 0.15, 0.2, 0, 0, 0, 0];
const FAR_WAVE = [0, 0, 0, 0, 0.4, 0.4, 0.4, 0.5, 0.15, 0.15, 0.15, 0.2, 0, 0, 0, 0];
/** Ground flashes are added by their alpha (particle-systems.ts `adds`): here with it multiplied in. */
const LIGHT = [0.42, 0.43, 0.44, 0, 0.2, 0.2, 0.21, 0, 0.02, 0.02, 0.02, 0, 0, 0, 0, 0];
const FLARE = [0.9, 0.97, 0.99, 0.8, 0.18, 0.23, 0.3, 0.5, 0, 0, 0, 0];

// waterring: the foam where it went in, spreading to three times its size.
const foam = (size: number, life: number, spin: number, swell = 2): WaterSystem => ({
  shape: WaterShape.foam,
  lie: Lie.flat,
  count: 1,
  life,
  size,
  swell,
  spin,
  height: 1,
  colours: FOAM,
});

// brightwakefoam: the bright foam that stays after a large splash.
const lace = ([size, sizeSpread]: Spread, life: number): WaterSystem => ({
  shape: WaterShape.lace,
  lie: Lie.flat,
  count: 1,
  life,
  lifeSpread: 40,
  size,
  sizeSpread,
  swell: 0.15,
  swellSpread: 0.7,
  spin: 6,
  height: 3,
  colours: LACE,
});

// circlewaves: small crests running outwards.
const waves = (
  count: number,
  [life, lifeSpread]: Spread,
  [size, sizeSpread]: Spread,
  [speed, speedSpread]: Spread,
  drag: number,
): WaterSystem => ({
  shape: WaterShape.wave,
  lie: Lie.along,
  extra: true,
  count,
  life,
  lifeSpread,
  size,
  sizeSpread,
  growth: 0.8,
  speed,
  speedSpread,
  drag,
  rot: 90,
  height: 4,
  spread: 10,
  colours: WAVES,
});

// waterrush: the column of spray, slowly falling back. It starts lower and rises slower than BAR's, which
// hangs in the air: this one stands on the water.
const PLUME_START = 0.3;
const PLUME_SPEED = 0.55;
const plume = (
  count: number,
  [life, lifeSpread]: Spread,
  [size, sizeSpread]: Spread,
  [speed, speedSpread]: Spread,
  height: number,
  spread = 0,
): WaterSystem => ({
  shape: WaterShape.plume,
  lie: Lie.upright,
  count,
  life,
  lifeSpread,
  size,
  sizeSpread,
  growth: 0.8,
  speed: speed * PLUME_SPEED,
  speedSpread: speedSpread * PLUME_SPEED,
  drag: 0.97,
  rot: spread > 0 ? 6 : 1,
  gravity: spread > 0 ? -0.06 : -0.12,
  height: height * PLUME_START,
  heightSpread: 20,
  spread,
  colours: WAVES,
});

// sparks: streaks of water shot up from under the surface.
const streaks = (
  count: number,
  [life, lifeSpread]: Spread,
  [size, sizeSpread]: Spread,
  [speed, speedSpread]: Spread,
  drag: number,
  growth: number,
): WaterSystem => ({
  shape: WaterShape.streak,
  lie: Lie.along,
  count,
  life,
  lifeSpread,
  size,
  sizeSpread,
  growth,
  sizeMod: 0.99,
  speed,
  speedSpread,
  drag,
  rot: 5,
  rotSpread: 10,
  height: -32,
  spread: 10,
  colours: STREAKS,
});

// waterexplosion: clouds of spray thrown up and falling.
const spray = (
  count: number,
  [life, lifeSpread]: Spread,
  [size, sizeSpread]: Spread,
  [speed, speedSpread]: Spread,
  drag: number,
  colours: readonly number[] = SPRAY,
  gravity = -0.1,
): WaterSystem => ({
  shape: WaterShape.spray,
  lie: Lie.along,
  count,
  life,
  lifeSpread,
  size,
  sizeSpread,
  growth: -0.21,
  speed,
  speedSpread,
  drag,
  rot: 20,
  rotSpread: 20,
  gravity,
  height: 18,
  colours,
});

// dirt: drops flung out of a very large splash.
const drops = (count: number, [life, lifeSpread]: Spread, speed: Spread): WaterSystem => ({
  shape: WaterShape.drops,
  lie: Lie.upright,
  extra: true,
  count,
  life,
  lifeSpread,
  size: 30,
  sizeSpread: 30,
  growth: -0.08,
  speed: speed[0],
  speedSpread: speed[1],
  drag: 0.97,
  rot: 30,
  rotSpread: 16,
  gravity: -0.12,
  height: 3,
  colours: FOAM,
});

// groundflash_white: the light on the water.
const light = (size: number, growth: number, life: number): WaterSystem => ({
  shape: WaterShape.flash,
  lie: Lie.flat,
  count: 1,
  life,
  size,
  growth,
  height: 2,
  colours: LIGHT,
});

// brightflare: a nuclear blast's first moment.
const flare = (size: number, height: number): WaterSystem => ({
  shape: WaterShape.flare,
  lie: Lie.flat,
  count: 1,
  life: 15,
  size,
  swell: 0.2,
  height,
  colours: FLARE,
});

// shockwave and brightwakewave: a wide ring running over the water.
const ring = (
  count: number,
  life: number,
  [size, sizeSpread]: Spread,
  swell: number,
  colours: readonly number[],
): WaterSystem => ({
  shape: WaterShape.ring,
  lie: Lie.flat,
  count,
  life,
  size,
  sizeSpread,
  swell,
  height: 2,
  colours,
});

const look = (
  name: string,
  reach: number,
  systems: readonly WaterSystem[],
  forAll = false,
): SplashLook => ({
  name,
  forAll,
  systems: systems.map(readyWater),
  reach,
  span: Math.max(...systems.map(systemSpan)),
});

/** From the smallest to the largest. */
export const SPLASH_LOOKS: readonly SplashLook[] = [
  look("tiny", 45, [
    foam(10.9, 65, 2, 1.8),
    waves(4, [4, 28], [0.8, 1], [1.4, 0.3], 0.93),
    spray(8, [13, 13], [1.5, 12], [1.8, 3.8], 0.96, THIN_SPRAY),
    streaks(4, [8, 16], [4, 12], [0.8, 8], 0.9, -0.55),
  ]),
  look("small", 60, [
    foam(12.5, 65, 8),
    waves(6, [4, 28], [1, 2], [1.2, 0.3], 0.94),
    spray(10, [15, 15], [2, 16], [2, 4], 0.95, THIN_SPRAY),
    streaks(8, [11, 21], [6, 18], [1, 8], 0.92, -0.6),
  ]),
  look("medium", 100, [
    foam(16.9, 80, 2),
    waves(8, [5, 32], [1, 3], [2, 0.3], 0.93),
    spray(10, [16, 16], [3, 21], [2.6, 4.3], 0.96, THIN_SPRAY),
    streaks(10, [18, 30], [7.5, 22], [1.7, 12], 0.93, -0.5),
    plume(1, [15, 40], [4, 32], [5, 0], 50),
  ]),
  look("large", 140, [
    foam(22.9, 90, 10),
    waves(10, [5, 36], [1.9, 4], [3, 0.3], 0.92),
    spray(11, [18, 18], [3.5, 23], [2.8, 4.5], 0.96),
    streaks(18, [23, 33], [7.8, 25], [1.8, 12], 0.94, -0.45),
    plume(1, [40, 70], [11, 55], [5, 0], 50),
  ]),
  look("huge", 200, [
    foam(32.9, 120, 10),
    lace([48, 30], 120),
    waves(12, [5, 40], [2, 5], [3, 0.3], 0.93),
    spray(12, [24, 22], [3.8, 25], [4, 4.7], 0.95),
    streaks(24, [25, 35], [8.5, 27], [1.8, 12], 0.94, -0.45),
    plume(2, [45, 75], [15, 60], [6.8, 1.7], 50),
  ]),
  look(
    "gigantic",
    400,
    [
      light(200, 3, 125),
      foam(60, 120, 11),
      lace([110, 65], 120),
      ring(1, 24, [8, 0], -24, FOAM),
      waves(10, [50, 80], [6, 18], [1.8, 11], 0.98),
      spray(11, [50, 42], [22, 55], [6, 16], 0.95),
      streaks(9, [65, 55], [28.5, 36], [8, 16], 0.96, -0.25),
      plume(4, [50, 80], [40, 170], [10.5, 7], 100, 100),
      drops(15, [50, 55], [4, 13]),
    ],
    true,
  ),
  look(
    "nuclear",
    900,
    [
      flare(900, 70),
      light(280, 3, 145),
      foam(140.9, 160, 0),
      lace([300, 110], 110),
      ring(2, 130, [90, 200], 0.5, FAR_WAVE),
      ring(1, 170, [32, 0], -16, FOAM),
      waves(20, [80, 110], [9, 25], [3.2, 30], 0.98),
      spray(20, [90, 40], [42.8, 90], [8, 26], 0.96, SPRAY, -0.06),
      streaks(26, [80, 65], [34, 38], [12.8, 24], 0.96, -0.25),
      plume(9, [100, 120], [95, 240], [13.2, 8], 110, 130),
      drops(24, [70, 75], [6, 15]),
    ],
    true,
  ),
  look(
    "large nuclear",
    1300,
    [
      flare(1100, 10),
      light(520, 5, 220),
      foam(190.9, 170, 0),
      lace([400, 120], 120),
      ring(2, 130, [120, 240], 0.5, FAR_WAVE),
      ring(1, 220, [50, 0], -16, FOAM),
      ring(1, 20, [20, 0], -19, FOAM),
      waves(20, [80, 110], [12, 27], [3.5, 33], 0.98),
      spray(24, [110, 45], [60, 150], [11, 40], 0.952, SPRAY, -0.045),
      streaks(26, [90, 65], [80, 80], [16.8, 26], 0.95, -0.25),
      plume(9, [100, 140], [120, 280], [18, 11], 110, 130),
      drops(28, [80, 85], [6, 15]),
    ],
    true,
  ),
];

/** A splash is this look or the next one from this measure of damage and area on (getSplashCEG). */
const FROM_MEASURE = [0, 12, 24, 48, 64, 200, 400, 600];
/** The gadget does not watch the explosions of weapons with a smaller damage radius. */
const LEAST_RADIUS = 8;
/** Damage counts for a twentieth of its number. */
const DAMAGE_SHARE = 1 / 20;
/** The D-gun's is a fixed number. */
const DGUN_BONUS = 80;

const NO_SPLASH_KINDS: ReadonlySet<number> = new Set([
  ShotKind.Laser,
  ShotKind.Beam,
  ShotKind.Emg,
  ShotKind.Flame,
  ShotKind.Lightning,
]);

/** The units whose weapons BAR gives `water_splash = 0`: fire, acid and junos. */
const NO_SPLASH_NAMES =
  /^(arm|cor|leg)juno_|^(corsb|legnap|legphoenix|legbart|legperdition|legspbomber|leegmech|leginf|legbar)_|acid/;

/**
 * What the gadget goes by (getWeaponAOE): how near the surface weapon `def` must go off to splash, and
 * which splash it is; 0 for one that never does.
 */
export function splashMeasure(def: WeaponDefInfo | undefined): number {
  if (!def?.present || def.harmless || def.areaOfEffect <= LEAST_RADIUS) return 0;
  if (NO_SPLASH_KINDS.has(def.kind) || NO_SPLASH_NAMES.test(def.name)) return 0;
  const bonus = def.kind === ShotKind.Fireball ? DGUN_BONUS : damageOf(def) * DAMAGE_SHARE;
  return (def.areaOfEffect + bonus) / 2;
}

/** The one splash BAR names by hand. */
const TACTICAL_NUKE = { name: "cortron_cortron_weapon", look: 5 };

/** The index of weapon `def`'s splash (SPLASH_LOOKS), if it makes one. */
export function splashLook(def: WeaponDefInfo): number {
  if (def.name === TACTICAL_NUKE.name) return TACTICAL_NUKE.look;
  const measure = splashMeasure(def);
  let look = 0;
  while (look + 1 < FROM_MEASURE.length && measure >= (FROM_MEASURE[look + 1] as number)) look++;
  return look;
}
