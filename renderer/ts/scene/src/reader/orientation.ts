// Orientations as the render interface carries them: a unit quaternion
// (x, y, z, w) in two words of signed 16-bit halves, rotating model space into
// the world (model +z onto the object's front, +y onto its up). Helpers to
// unpack, interpolate and apply them; nothing allocates.
import { highHalf, lowHalf, ORIENTATION_SCALE } from "./layout.ts";

/** Writes the quaternion packed in words xy (x | y << 16) and zw at out[at .. at + 4]. */
export function unpackOrientation(xy: number, zw: number, out: Float32Array, at: number): void {
  out[at] = lowHalf(xy) / ORIENTATION_SCALE;
  out[at + 1] = highHalf(xy) / ORIENTATION_SCALE;
  out[at + 2] = lowHalf(zw) / ORIENTATION_SCALE;
  out[at + 3] = highHalf(zw) / ORIENTATION_SCALE;
}

/** The packed words of a quaternion (x, y, z, w), as the engine side writes them. */
export function packOrientation(q: readonly number[]): [number, number] {
  const half = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * ORIENTATION_SCALE) & 0xffff;
  const [x = 0, y = 0, z = 0, w = 1] = q;
  return [(half(x) | (half(y) << 16)) >>> 0, (half(z) | (half(w) << 16)) >>> 0];
}

/** The rotation about y that faces (sin heading, 0, cos heading). */
export function headingQuaternion(heading: number): [number, number, number, number] {
  return [0, Math.sin(heading / 2), 0, Math.cos(heading / 2)];
}

/**
 * The normalised interpolation from quaternion a to b (the short way round),
 * by alpha, written at out[at ..]. a and b are read at aAt and bAt.
 */
export function nlerp(
  a: Float32Array,
  aAt: number,
  b: Float32Array,
  bAt: number,
  alpha: number,
  out: Float32Array,
  at: number,
): void {
  let dot = 0;
  for (let k = 0; k < 4; k++) dot += (a[aAt + k] as number) * (b[bAt + k] as number);
  const sign = dot < 0 ? -1 : 1;
  let length = 0;
  for (let k = 0; k < 4; k++) {
    const from = sign * (a[aAt + k] as number);
    const value = from + ((b[bAt + k] as number) - from) * alpha;
    out[at + k] = value;
    length += value * value;
  }
  const scale = length > 0 ? 1 / Math.sqrt(length) : 0;
  for (let k = 0; k < 4; k++) out[at + k] = (out[at + k] as number) * scale;
  if (length === 0) out[at + 3] = 1;
}

/** The heading (as the engine defines it) of the front direction of quaternion q at q[at ..]. */
export function headingOf(q: Float32Array, at = 0): number {
  const x = q[at] as number;
  const y = q[at + 1] as number;
  const z = q[at + 2] as number;
  const w = q[at + 3] as number;
  // The image of +z: (2(xz + wy), 2(yz - wx), 1 - 2(x² + y²)).
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/** The image of +y (the object's up) under quaternion q at q[at ..], written at out[0 .. 3]. */
export function upOf(q: Float32Array, at: number, out: Float32Array): Float32Array {
  const x = q[at] as number;
  const y = q[at + 1] as number;
  const z = q[at + 2] as number;
  const w = q[at + 3] as number;
  out[0] = 2 * (x * y - w * z);
  out[1] = 1 - 2 * (x * x + z * z);
  out[2] = 2 * (y * z + w * x);
  return out;
}
