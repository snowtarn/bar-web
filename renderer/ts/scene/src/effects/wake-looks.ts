// The foam units leave on the water (BAR's effects/waterwake.lua): for each of its effects the systems
// that make its picture, with BAR's own numbers.
import { type ParticleMotion, systemSpan } from "./particle-systems.ts";
import {
  Lie,
  type ReadyWater,
  readyWater,
  WaterShape,
  type WaterSystem,
} from "./water-particles.ts";

export interface WakeLook {
  systems: readonly ReadyWater[];
  /** Frames until its last particle is gone. */
  span: number;
  /** How far it reaches, in elmos. */
  reach: number;
}

/** A start value and the random share added to it. */
type Spread = readonly [least: number, spread: number];

const AFTER_FOAM = [0.11, 0.11, 0.11, 0.15, 0.09, 0.09, 0.09, 0.1, 0, 0, 0, 0.01];
const FAINT = [0.15, 0.15, 0.15, 0.2, 0.3, 0.3, 0.3, 0.3, ...AFTER_FOAM];
const BRIGHT = [0.4, 0.4, 0.4, 0.28, 0.38, 0.38, 0.38, 0.38, ...AFTER_FOAM];
const TINY = [0.24, 0.24, 0.24, 0.24, 0.38, 0.38, 0.38, 0.38, ...AFTER_FOAM];
const TINY_LONG = [0.1, 0.1, 0.1, 0.05, 0.4, 0.4, 0.4, 0.38, ...AFTER_FOAM];
const SMALL_LONG = [0.11, 0.11, 0.11, 0.1, 0.4, 0.4, 0.4, 0.3, ...AFTER_FOAM];
const HOVER = [0.3, 0.3, 0.3, 0.25, 0.4, 0.4, 0.4, 0.3, ...AFTER_FOAM];
const RESTING = [
  0.35, 0.35, 0.35, 0.012, 0.55, 0.55, 0.55, 0.015, 0.25, 0.25, 0.25, 0.012, 0, 0, 0, 0.01,
];
const CHURNED = [0.65, 0.65, 0.7, 0.017, 0, 0, 0, 0.01];
const BOW = [0.55, 0.55, 0.55, 0.015, 0, 0, 0, 0.01];
const DROPS = [0.65, 0.65, 0.7, 0.26, 0.3, 0.31, 0.35, 0.05, 0, 0, 0, 0.005];
const VEINS = [0.4, 0.4, 0.4, 0.28, 0.6, 0.6, 0.6, 0.4, 0.13, 0.13, 0.13, 0.15, 0, 0, 0, 0.01];

// A ring of foam lying on the water, spreading and turning slowly.
const ring = (
  shape: WaterShape,
  life: number,
  [size, sizeSpread]: Spread,
  [swell, swellSpread]: Spread,
  about: Pick<WaterSystem, "spin" | "spread" | "extra"> & Pick<ParticleMotion, "colours">,
): WaterSystem => ({
  shape,
  lie: Lie.flat,
  count: 1,
  life,
  size,
  sizeSpread,
  swell,
  swellSpread,
  height: 1,
  ...about,
});

// Drops thrown up at the bow.
const drops = (
  [speed, speedSpread]: Spread,
  rot: number,
  spread: number,
  [size, sizeSpread]: Spread = [5, 6],
): WaterSystem => ({
  shape: WaterShape.drops,
  lie: Lie.upright,
  count: 1,
  life: 10,
  lifeSpread: 12,
  size,
  sizeSpread,
  growth: 0.1,
  sizeMod: 0.98,
  speed,
  speedSpread,
  drag: 0.84,
  rot,
  rotSpread: 4,
  gravity: -0.08,
  spread,
  colours: DROPS,
});

// The splash where the bow comes down.
const bow = (life: number, size: Spread, swell: Spread, thrown: WaterSystem): WakeLook =>
  look(ring(lace, life, size, swell, { spin: 50, colours: BOW }), thrown);

const resting = (life: number, size: Spread, spread = 0): WakeLook =>
  look(ring(lace, life, size, [0.9, 0.5], { spin: 15, spread, colours: RESTING }));

const churned = (life: number): WaterSystem =>
  ring(lace, life, [8, 6], [0.7, 1.1], { spin: 50, colours: CHURNED });

// The furthest a system's particles get: a ring grown, or a drop thrown (drag stops it).
const reachOf = (system: WaterSystem): number => {
  const { size, sizeSpread = 0, swell = 0, swellSpread = 0, spread = 0 } = system;
  const { speed = 0, speedSpread = 0, drag = 0 } = system;
  const grown = (size + sizeSpread) * (1 + Math.max(0, swell + swellSpread));
  return grown + spread * Math.SQRT2 + (speed + speedSpread) / (1 - drag);
};

const look = (...systems: WaterSystem[]): WakeLook => ({
  systems: systems.map(readyWater),
  span: Math.max(...systems.map(systemSpan)),
  reach: Math.max(...systems.map(reachOf)),
});

const { foam, lace } = WaterShape;

/** By the name of BAR's effect. */
export const WAKE_LOOKS = {
  "waterwake-tiny": look(
    ring(foam, 55, [4.1, 3], [2.5, 1.1], { spin: 70, spread: 4, colours: TINY }),
  ),
  "waterwake-small": look(
    ring(foam, 70, [7, 4], [1.4, 1.3], { spin: 50, spread: 5, colours: BRIGHT }),
  ),
  "waterwake-medium": look(
    ring(foam, 80, [7.5, 4.5], [1.3, 1.1], { spin: 50, spread: 7, colours: FAINT }),
  ),
  "waterwake-large": look(
    ring(foam, 150, [6, 10], [2, 1.9], { spin: 20, spread: 10, colours: FAINT }),
    ring(lace, 30, [6, 6], [1.5, 1.6], { spin: 25, spread: 10, extra: true, colours: VEINS }),
  ),
  "waterwake-huge": look(
    ring(foam, 250, [5, 15], [2, 1.9], { spin: 20, spread: 12, colours: FAINT }),
    ring(lace, 40, [7, 7], [1.6, 1.7], { spin: 25, spread: 10, extra: true, colours: VEINS }),
  ),
  "waterwake-tiny-long": look(
    ring(foam, 55, [9, 2.5], [0.2, 0.4], { spin: 60, spread: 5, colours: TINY_LONG }),
  ),
  "waterwake-small-long": look(
    ring(foam, 80, [16, 4], [-0.1, 0.3], { spin: 60, spread: 5, colours: SMALL_LONG }),
    churned(22),
  ),
  "waterwake-medium-splash": look(
    ring(foam, 70, [7.5, 4.5], [1.3, 1.1], { spin: 50, spread: 7, colours: FAINT }),
    churned(18),
  ),
  "waterwake-small-hover": look(
    ring(foam, 40, [7, 3], [1.5, 1], { spin: 50, spread: 5, colours: HOVER }),
  ),
  "bowsplash-small": bow(19, [4.8, 1.7], [3.4, 1.6], drops([2.2, 2], 50, 10)),
  "bowsplash-medium": bow(21, [7.5, 5.5], [2, 1], drops([4, 2.6], 60, 10)),
  "bowsplash-large": bow(23, [8.9, 6.2], [2.1, 0.8], drops([4.5, 2.8], 65, 15)),
  "bowsplash-huge": bow(24, [11, 7.8], [1.8, 0.9], drops([5.5, 3.5], 50, 10)),
  "bowsplash-small-hover": look(drops([2.4, 2.2], 50, 10, [6, 6])),
  "hover-wake-tiny": resting(42, [8.1, 2.8]),
  "hover-wake-small": resting(45, [9.9, 4.5]),
  "hover-wake-large": resting(50, [12.9, 5.5], 4),
} as const satisfies Record<string, WakeLook>;

export type WakeEffect = keyof typeof WAKE_LOOKS;
