// An orientation as three angles instead of a quaternion's four parts: the turn about the vertical
// (heading), then a tilt about a level axis, given as that axis (x, z) times the angle. A unit that
// turns on the spot changes one of them, one on level ground has no tilt. An error in any of them is
// the same error in the orientation, also for a unit that is upside down. Angles are in turns.
export type Quaternion = [number, number, number, number]; // x, y, z, w
export type Angles = [heading: number, tiltX: number, tiltZ: number];

const RADIANS = 2 * Math.PI; // of a turn

export function anglesOf([x, y, z, w]: Quaternion): Angles {
  const [upright, tilted] = [Math.hypot(y, w), Math.hypot(x, z)];
  const [s, c] = upright === 0 ? [0, 1] : [y / upright, w / upright];
  const by = tilted === 0 ? 0 : (2 * Math.atan2(tilted, upright)) / RADIANS / tilted;
  return [(2 * Math.atan2(s, c)) / RADIANS, (x * c + z * s) * by, (z * c - x * s) * by];
}

export function quaternionOf([heading, tiltX, tiltZ]: Angles): Quaternion {
  const half = (heading * RADIANS) / 2;
  const [s, c] = [Math.sin(half), Math.cos(half)];
  const tilt = Math.hypot(tiltX, tiltZ);
  const upright = Math.cos((tilt * RADIANS) / 2);
  const by = tilt === 0 ? 0 : Math.sin((tilt * RADIANS) / 2) / tilt;
  const [x, z] = [tiltX * by, tiltZ * by];
  const side = upright * c < 0 ? -1 : 1; // the interface's w is never negative
  return [(x * c - z * s) * side, upright * s * side, (z * c + x * s) * side, upright * c * side];
}
