// Picking by the pointer's ray: the ray through a pixel, and where it meets a unit's collision
// shape. The engine picks by the unit's collision volume, which for most units is the ellipsoid
// that fits the model's box (the engine's default volume); a click that misses the volume does
// not pick the unit, however large its bounding sphere is.

import { invert, type Mat4 } from "../math/mat4.ts";

/** A ray: origin + t * direction, t from 0 (the near plane) to 1 (the far plane). */
export class PickRay {
  readonly origin = new Float64Array(3);
  readonly direction = new Float64Array(3);
  private readonly inverse = new Float64Array(16);

  /** The ray through pixel (x, y) of a view `width` by `height`; false if the matrix has no inverse. */
  through(viewProjection: Mat4, x: number, y: number, width: number, height: number): boolean {
    if (!invert(this.inverse, viewProjection)) return false;
    const ndcX = (x / width) * 2 - 1;
    const ndcY = 1 - (y / height) * 2;
    const far = this.unproject(ndcX, ndcY, 1, this.direction);
    const near = this.unproject(ndcX, ndcY, 0, this.origin);
    for (let k = 0; k < 3; k++) this.direction[k] = (far[k] as number) - (near[k] as number);
    return true;
  }

  private unproject(x: number, y: number, z: number, out: Float64Array): Float64Array {
    const m = this.inverse;
    const at = (row: number) =>
      (m[row] as number) * x +
      (m[4 + row] as number) * y +
      (m[8 + row] as number) * z +
      (m[12 + row] as number);
    const w = at(3);
    for (let k = 0; k < 3; k++) out[k] = at(k) / w;
    return out;
  }
}

// v rotated by the quaternion (x, y, z, w) turned the other way (into the unit's own space).
function unrotate(q: ArrayLike<number>, qAt: number, v: Float64Array, out: Float64Array): void {
  const [x, y, z, w] = [
    -(q[qAt] as number),
    -(q[qAt + 1] as number),
    -(q[qAt + 2] as number),
    q[qAt + 3] as number,
  ];
  const [vx, vy, vz] = [v[0] as number, v[1] as number, v[2] as number];
  const cx = y * vz - z * vy + w * vx;
  const cy = z * vx - x * vz + w * vy;
  const cz = x * vy - y * vx + w * vz;
  out[0] = vx + 2 * (y * cz - z * cy);
  out[1] = vy + 2 * (z * cx - x * cz);
  out[2] = vz + 2 * (x * cy - y * cx);
}

const local = new Float64Array(3);
const aim = new Float64Array(3);
const offset = new Float64Array(3);

/**
 * Where `ray` meets the ellipsoid inscribed in a box (centre and half sizes in the unit's own
 * space, `box` from `boxAt`) of the unit at `position` turned by the quaternion `turn` (from
 * `turnAt`): its ingress and egress t into `span`, false for a miss (or an ellipsoid behind the
 * ray's origin).
 */
export function ellipsoidSpan(
  ray: PickRay,
  position: ArrayLike<number>,
  positionAt: number,
  turn: ArrayLike<number>,
  turnAt: number,
  box: ArrayLike<number>,
  boxAt: number,
  span: Float64Array,
): boolean {
  for (let k = 0; k < 3; k++)
    offset[k] = (ray.origin[k] as number) - (position[positionAt + k] as number);
  unrotate(turn, turnAt, offset, local);
  unrotate(turn, turnAt, ray.direction, aim);
  let a = 0;
  let b = 0;
  let c = -1;
  for (let k = 0; k < 3; k++) {
    const half = box[boxAt + 3 + k] as number;
    const o = ((local[k] as number) - (box[boxAt + k] as number)) / half;
    const d = (aim[k] as number) / half;
    a += d * d;
    b += o * d;
    c += o * o;
  }
  const discriminant = b * b - a * c;
  if (discriminant < 0 || a === 0) return false;
  const root = Math.sqrt(discriminant);
  span[0] = (-b - root) / a;
  span[1] = (-b + root) / a;
  return span[1] >= 0;
}
