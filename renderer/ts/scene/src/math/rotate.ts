/** out[at .. at + 3) = q · v, q the unit quaternion (x, y, z, w) at place[from .. from + 4). */
export function rotate(
  place: Float32Array,
  from: number,
  v: Float32Array,
  out: Float32Array,
  at: number,
): void {
  const qx = place[from] as number;
  const qy = place[from + 1] as number;
  const qz = place[from + 2] as number;
  const qw = place[from + 3] as number;
  const vx = v[0] as number;
  const vy = v[1] as number;
  const vz = v[2] as number;
  const cx = qy * vz - qz * vy;
  const cy = qz * vx - qx * vz;
  const cz = qx * vy - qy * vx;
  out[at] = vx + 2 * (qw * cx + (qy * cz - qz * cy));
  out[at + 1] = vy + 2 * (qw * cy + (qz * cx - qx * cz));
  out[at + 2] = vz + 2 * (qw * cz + (qx * cy - qy * cx));
}
