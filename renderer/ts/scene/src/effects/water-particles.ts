// The particles of what happens at the water's surface (splashes.ts, wakes.ts): foam and rings lying
// on it, spray above it. As the blasts' particles (clouds.ts), BAR's effects (CEGs) worked out on the
// CPU for the time drawn, into one array that both backends draw right after the water. The shapes
// stand in for BAR's textures (webgpu's shaders/water-particle.wgsl, webgl2's water-particle.vert/.frag).
import type { LodView } from "../units/unit-batches.ts";
import {
  type Emitter,
  Lived,
  lived,
  moveParticle,
  PARTICLE_FLOATS,
  ParticleFloat,
  type ParticleMotion,
  particleSeed,
  type Ready,
  randoms,
  ready,
  writeShape,
} from "./particle-systems.ts";

/** What a particle looks like: the texture of BAR's it stands in for. */
export const WaterShape = {
  foam: 0, // wakegrey, explowater: clumps of foam, thicker in the middle and towards the edge
  lace: 1, // waterfoam: thin veins of foam
  plume: 2, // waterrush: spray thrown up, wider at the top
  wave: 3, // wave: a small crest
  streak: 4, // gunshotxl: a thin streak of water
  drops: 5, // randomdots: a few drops
  flash: 6, // groundflashwhite: a light on the water
  flare: 7, // exploflare: a glow, brightest in the middle
  ring: 8, // explosionwave, blastwave: a wide soft ring
  spray: 9, // explowater in the air: a ragged clump
} as const;
export type WaterShape = (typeof WaterShape)[keyof typeof WaterShape];

/** How a particle's square lies: facing the camera, flat on the water, or turned along its motion. */
export const Lie = { upright: 0, flat: 1, along: 2 } as const;
export type Lie = (typeof Lie)[keyof typeof Lie];

/** Bits of the shape word beside the shape (the shaders read them). */
const LIE_SHIFT = 4;
const AXIS_DOWN = 0x40;

/** Floats per particle: as a blast's (particle-systems.ts), its last two the x and z of the square's axis. */
export const WATER_PARTICLE_FLOATS = PARTICLE_FLOATS;
const AXIS = ParticleFloat.shape + 2;

/** Particles drawn at most. */
export const WATER_PARTICLE_CAPACITY = 8192;

export interface WaterSystem extends ParticleMotion {
  shape: WaterShape;
  lie: Lie;
  /**
   * The engine's growth of a flat picture (CBitmapMuzzleFlame): over its life it becomes this many
   * times its size larger, fast at first.
   */
  swell?: number;
  swellSpread?: number;
  /** How fast it may turn, in degrees a second either way. */
  spin?: number;
  /** Left out in the low preset. */
  extra?: boolean;
}

/** A system to emit from (Ready): how it swells and turns in an array too. */
export type ReadyWater = Ready<WaterSystem> & { readonly turning: Float64Array };
const Turning = { swell: 0, swellSpread: 1, spin: 2 } as const;

export const readyWater = (system: WaterSystem): ReadyWater => ({
  ...ready(system),
  turning: Float64Array.of(system.swell ?? 0, system.swellSpread ?? 0, system.spin ?? 0),
});

export class WaterParticles {
  readonly data = new Float32Array(WATER_PARTICLE_CAPACITY * WATER_PARTICLE_FLOATS);
  count = 0;
  /** Off (low preset): the systems marked extra, half of the others' spray and what is small are left out. */
  full = true;
  private readonly next = new Float32Array(PARTICLE_FLOATS);

  /** What reaches less far than this on the screen is not worth emitting. */
  get leastPixels(): number {
    return this.full ? 1 : 4;
  }

  clear(): void {
    this.count = 0;
  }

  /** Adds the particles of `systems` from `emitter` that are alive. */
  emit(systems: readonly ReadyWater[], emitter: Emitter): void {
    for (let k = 0; k < systems.length; k++) {
      const system = systems[k] as ReadyWater;
      if (system.extra && !this.full) continue;
      for (let j = 0; j < system.count; j += this.full ? 1 : 2)
        this.put(system, emitter, particleSeed(emitter.seed + k * 104729 + j * 31));
    }
  }

  private put(system: ReadyWater, emitter: Emitter, seed: number): void {
    if (this.count >= WATER_PARTICLE_CAPACITY) return;
    const { data } = this;
    const at = this.count * WATER_PARTICLE_FLOATS;
    if (!moveParticle(system, emitter, seed, data, at)) return;
    this.count++;
    swell(system.turning, data, at + ParticleFloat.size);
    let word = system.shape | (system.lie << LIE_SHIFT);
    if (system.lie === Lie.flat) this.turn(system, emitter, at);
    else if (system.lie === Lie.along && this.point(system, emitter, seed, at)) word |= AXIS_DOWN;
    writeShape(word, data, at);
  }

  // A flat particle's axis: turned at random, and turning.
  private turn({ turning }: ReadyWater, { age }: Emitter, at: number): void {
    const spin = ((randoms[10] as number) * 2 - 1) * (turning[Turning.spin] as number);
    const angle = (randoms[11] as number) * Math.PI * 2 + (((spin * Math.PI) / 180) * age) / 30;
    this.data[at + AXIS] = Math.cos(angle);
    this.data[at + AXIS + 1] = Math.sin(angle);
  }

  // The axis along a particle's motion, from where it is a little later: returns whether it points down.
  private point(system: ReadyWater, emitter: Emitter, seed: number, at: number): boolean {
    const { data, next } = this;
    const { age } = emitter;
    emitter.age = age + 0.25;
    const lives = moveParticle(system, emitter, seed, next, 0);
    emitter.age = age;
    const x = lives ? (next[0] as number) - (data[at] as number) : 0;
    const y = lives ? (next[1] as number) - (data[at + 1] as number) : 1;
    const z = lives ? (next[2] as number) - (data[at + 2] as number) : 0;
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    data[at + AXIS] = x / length;
    data[at + AXIS + 1] = z / length;
    return y < 0;
  }
}

// Makes the size at data[at] what it is after the share of its life the particle has lived
// (CBitmapMuzzleFlame::Draw).
function swell(turning: Float64Array, data: Float32Array, at: number): void {
  const left = 1 - (lived[Lived.share] as number);
  const by =
    (turning[Turning.swell] as number) +
    (randoms[9] as number) * (turning[Turning.swellSpread] as number);
  data[at] = Math.abs((data[at] as number) * (1 + by * (1 - left * left)));
}

/** The part of a LodView that tells what is in the picture. */
export type PictureView = Pick<LodView, "viewProjection" | "pixelsPerUnit">;

/** Whether something `reach` elmos around (x, 0, z) is in the picture and reaches over `least` pixels. */
export function inPicture(
  view: PictureView,
  x: number,
  z: number,
  reach: number,
  least: number,
): boolean {
  const m = view.viewProjection;
  const w = axisAt(m, 3, x, z);
  if (w + reach <= 0 || reach * view.pixelsPerUnit < w * least) return false;
  return beside(m, 0, x, z, reach, w) && beside(m, 1, x, z, reach, w);
}

const axisAt = (m: Float32Array, row: number, x: number, z: number) =>
  (m[row] as number) * x + (m[row + 8] as number) * z + (m[row + 12] as number);

function beside(
  m: Float32Array,
  row: number,
  x: number,
  z: number,
  reach: number,
  w: number,
): boolean {
  const a = m[row] as number;
  const b = m[row + 4] as number;
  const c = m[row + 8] as number;
  const margin = reach * (Math.sqrt(a * a + b * b + c * c) + 1);
  return Math.abs(axisAt(m, row, x, z)) <= w + margin;
}
