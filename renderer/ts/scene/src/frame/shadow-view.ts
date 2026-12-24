// The sun's view of the ground on screen: the matrix the shadow map is drawn and
// read with. It looks along the sunlight at the rectangle that holds the ground the
// camera sees. The rectangle's sides grow in steps and its place moves by whole
// texels, so that a shadow's edge stands still while the camera moves or zooms.
import { invert } from "../math/mat4.ts";

/** A direction in the world, unit length. */
export type Direction = readonly [x: number, y: number, z: number];

/** What the view needs of the camera (OrbitCamera has it). */
export interface Eye {
  readonly eye: Float32Array;
  readonly distance: number;
}

/** Ground further from the camera than this, in camera distances, has no shadows. */
const REACH = 3.5;
/** The rectangle is this much larger than the ground seen: hills rise out of it. */
const MARGIN = 1.12;
/** The rectangle's sides are powers of this. */
const STEP = 1.15;
/** How far along the light from the ground's middle the view reaches, besides its sides (elmos). */
const DEPTH = 2000;
/** The shadow map in tiles of so many texels a side, whose least and greatest depths are kept (webgpu's shadow-range.ts). */
export const SHADOW_TILE = 16;
/** Those of a place are of its tile and so many tiles around it: a soft edge reaches no further. */
export const SHADOW_TILES_AROUND = 2;
/** The sun that shadows fall from is never lower than this: no shadow is endless. */
export const LOWEST_SUN = 0.2;

/** The direction towards the sun that shadows fall from: the sun's, raised to at least LOWEST_SUN. */
export function shadowSun(x: number, y: number, z: number): Direction {
  if (y >= LOWEST_SUN) return [x, y, z];
  const flat = Math.hypot(x, z);
  const across = Math.sqrt(1 - LOWEST_SUN ** 2) / flat;
  return [x * across, LOWEST_SUN, z * across];
}

// One axis of the map: its direction in the world, and the ground seen along it. The numbers
// are in typed arrays, which writing to allocates nothing.
class Axis {
  readonly direction = new Float64Array(3);
  /** The middle of the map along the axis, and half its side. */
  readonly span = new Float64Array(2);
  private readonly seen = new Float64Array(2); // lowest, highest

  clear(): void {
    this.seen[0] = Number.POSITIVE_INFINITY;
    this.seen[1] = Number.NEGATIVE_INFINITY;
  }

  include(point: Float64Array): void {
    const { direction, seen } = this;
    let at = 0;
    for (let k = 0; k < 3; k++) at += (direction[k] as number) * (point[k] as number);
    seen[0] = Math.min(seen[0] as number, at);
    seen[1] = Math.max(seen[1] as number, at);
  }

  // Half the side: a power of STEP that holds the ground; the middle: on a whole texel.
  settle(size: number): void {
    const low = this.seen[0] as number;
    const high = this.seen[1] as number;
    const needed = Math.max(((high - low) / 2) * MARGIN, 1);
    const half = STEP ** Math.ceil(Math.log(needed) / Math.log(STEP));
    const texel = (half * 2) / size;
    this.span[0] = Math.round((high + low) / 2 / texel) * texel;
    this.span[1] = half;
  }

  // The matrix's row `row`: clip = (along - middle) / half.
  write(matrix: Float32Array, row: number): void {
    const { direction, span } = this;
    const half = span[1] as number;
    for (let k = 0; k < 3; k++) matrix[k * 4 + row] = (direction[k] as number) / half;
    matrix[12 + row] = -(span[0] as number) / half;
  }
}

export class ShadowView {
  /** World to the shadow map's clip space (depth 0 nearest the sun to 1), column-major. */
  readonly matrix = new Float32Array(16).fill(1, 15);
  private sun: Direction | null = null;
  private readonly inverse = new Float64Array(16);
  private readonly ray = new Float64Array(4);
  private readonly right = new Axis(); // level with the ground, across the light
  private readonly up = new Axis();
  private readonly towardsSun = new Axis();
  private readonly axes = [this.right, this.up, this.towardsSun];

  /** The longer side of a texel, elmos, in a map `size` texels a side. */
  texel(size: number): number {
    return (this.longer() * 2) / size;
  }

  /**
   * Looks at the ground (at height `ground`) that `camera` sees with this view-projection,
   * along the light from `sun`, for a map `size` texels a side.
   */
  look(
    viewProjection: Float32Array,
    camera: Eye,
    ground: number,
    sun: Direction,
    size: number,
  ): void {
    if (!invert(this.inverse, viewProjection)) return;
    if (sun !== this.sun) this.turn(sun);
    const { right, up, towardsSun, matrix } = this;
    for (const axis of this.axes) axis.clear();
    for (let corner = 0; corner < 4; corner++)
      this.include(camera, ground, (corner & 1) * 2 - 1, (corner >> 1) * 2 - 1);
    for (const axis of this.axes) axis.settle(size);
    towardsSun.span[1] = -2 * (this.longer() * 2 + DEPTH); // depth: 1/2 at the middle, less nearer the sun
    right.write(matrix, 0);
    up.write(matrix, 1);
    towardsSun.write(matrix, 2);
    matrix[14] = (matrix[14] as number) + 0.5;
  }

  private longer(): number {
    return Math.max(this.right.span[1] as number, this.up.span[1] as number);
  }

  // Turns the axes to the light.
  private turn(sun: Direction): void {
    const [x, y, z] = sun;
    const flat = Math.hypot(x, z);
    const [rx, rz] = flat < 1e-6 ? [1, 0] : [z / flat, -x / flat];
    this.right.direction.set([rx, 0, rz]);
    this.up.direction.set([y * rz, z * rx - x * rz, -y * rx]);
    this.towardsSun.direction.set(sun);
    this.sun = sun;
  }

  // Where the picture's corner (x, y), in clip space, meets the ground, or how far it reaches.
  private include({ eye, distance }: Eye, ground: number, x: number, y: number): void {
    const { ray, inverse: m } = this;
    // The far plane's point (x, y, 1, 1).
    for (let row = 0; row < 4; row++)
      ray[row] =
        (m[row] as number) * x +
        (m[4 + row] as number) * y +
        (m[8 + row] as number) +
        (m[12 + row] as number);
    const w = ray[3] as number;
    for (let k = 0; k < 3; k++) ray[k] = (ray[k] as number) / w - (eye[k] as number);
    const down = ray[1] as number;
    const across = (ray[0] as number) ** 2 + (ray[2] as number) ** 2;
    const far = (distance * REACH) / Math.sqrt(across + down ** 2); // Math.hypot allocates
    const t = down < 0 ? Math.min((ground - (eye[1] as number)) / down, far) : far;
    for (let k = 0; k < 3; k++) ray[k] = (eye[k] as number) + (ray[k] as number) * t;
    ray[1] = ground;
    for (const axis of this.axes) axis.include(ray);
  }
}
