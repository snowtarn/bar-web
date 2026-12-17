// Where a projectile is and which way its model points, at a drawn time,
// from its keyframe (shot-instances.ts, the interface's motion rule). The
// engine draws a weapon projectile's model along its direction, which is its
// velocity's (CProjectile::GetTransformMatrix: model z along the motion, model
// y up as far as the motion allows, no spin). Nothing allocates: values pass
// through typed arrays, not as arguments or results (a number passed to a
// call that is not inlined is allocated on the heap).
import { put } from "../math/put.ts";
import { projectileMotion } from "../reader/projectile-motion.ts";
import { PROJECTILE_FLOATS, ProjectileFloat } from "./shot-instances.ts";

/** Steeper than this (|direction.y|), the engine's side vector is world x. */
const STEEP = 0.95;

/** The rotation's matrix, columns x, y, z (one, reused). */
const BASIS = new Float32Array(9);

/**
 * The position (x y z) and velocity (x y z) of slot `slot` of `data` at time
 * `t` (frames), into out[0 .. 6), by the motion rule (projectile-motion.ts).
 */
export function motionAt(data: Float32Array, slot: number, t: number, out: Float32Array): void {
  const at = slot * PROJECTILE_FLOATS;
  const k = t - (data[at + ProjectileFloat.frame] as number);
  projectileMotion(data, at, ProjectileFloat, k, out, true);
}

/**
 * The rotation (quaternion x y z w at out[at ..]) that takes model space to the
 * world as the engine's projectile matrix does, for the direction at
 * direction[from .. from + 3): model z onto the direction, model x onto minus
 * the side vector (direction × up, or world x when steep), model y onto side ×
 * direction. A zero direction: no rotation.
 */
export function alongMotion(
  direction: Float32Array,
  from: number,
  out: Float32Array,
  at: number,
): void {
  const dx = direction[from] as number;
  const dy = direction[from + 1] as number;
  const dz = direction[from + 2] as number;
  const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (length === 0) {
    BASIS.set(IDENTITY);
    quaternionOf(BASIS, out, at);
    return;
  }
  const fx = dx / length;
  const fy = dy / length;
  const fz = dz / length;
  // The side vector: direction × up (0, 1, 0) = (-fz, 0, fx), or world x when
  // steep, made orthogonal to the direction (the engine leaves it skewed there).
  const level = Math.abs(fy) < STEEP;
  const rx = level ? -fz : 1 - fx * fx;
  const ry = level ? 0 : -fx * fy;
  const rz = level ? fx : -fx * fz;
  const side = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const sx = rx / side;
  const sy = ry / side;
  const sz = rz / side;
  const b = BASIS;
  b[0] = -sx; // model x: minus the side vector
  b[1] = -sy;
  b[2] = -sz;
  b[3] = sy * fz - sz * fy; // model y: side × direction
  b[4] = sz * fx - sx * fz;
  b[5] = sx * fy - sy * fx;
  b[6] = fx; // model z: the direction
  b[7] = fy;
  b[8] = fz;
  quaternionOf(b, out, at);
}

const IDENTITY = Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1);

// The quaternion (x y z w at out[at ..]) of the rotation whose matrix has
// columns m[0 .. 3), m[3 .. 6), m[6 .. 9).
function quaternionOf(m: Float32Array, out: Float32Array, at: number): void {
  const xx = m[0] as number;
  const xy = m[1] as number;
  const xz = m[2] as number;
  const yx = m[3] as number;
  const yy = m[4] as number;
  const yz = m[5] as number;
  const zx = m[6] as number;
  const zy = m[7] as number;
  const zz = m[8] as number;
  const trace = xx + yy + zz;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    put(out, at, (yz - zy) / s, (zx - xz) / s, (xy - yx) / s, s / 4);
  } else if (xx > yy && xx > zz) {
    const s = 2 * Math.sqrt(1 + xx - yy - zz);
    put(out, at, s / 4, (yx + xy) / s, (zx + xz) / s, (yz - zy) / s);
  } else if (yy > zz) {
    const s = 2 * Math.sqrt(1 + yy - xx - zz);
    put(out, at, (yx + xy) / s, s / 4, (zy + yz) / s, (zx - xz) / s);
  } else {
    const s = 2 * Math.sqrt(1 + zz - xx - yy);
    put(out, at, (zx + xz) / s, (zy + yz) / s, s / 4, (xy - yx) / s);
  }
}
