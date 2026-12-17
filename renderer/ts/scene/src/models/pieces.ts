// Piece transforms: decoding the engine's 16-byte records
// and composing them into model space. A transform is 8 floats: rotation
// quaternion x y z w, translation x y z, and 1 for a hidden piece (else 0).
// A record's Euler angles become the rotation as the engine makes it
// (S3DModelPiece::ComposeTransform: CQuaternion::FromEulerYPRNeg(-angles), and
// FromEulerYPRNeg(a) is FromEulerYPR(-a): so FromEulerYPR(angles) itself).
// Composition is the engine's (Transform::operator*): child in parent space,
// rotation parent·child, translation parent.t + parent.r · child.t.
import {
  highHalf,
  lowHalf,
  PIECE_ANGLE_STEP,
  PIECE_RECORD_WORDS,
  PIECE_TRANSLATION_STEP,
  PieceFlags,
} from "../reader/layout.ts";

export const TRANSFORM_FLOATS = 8;

/** Decodes record `index` of `words` into out[at .. at + 8). */
export function decodePiece(
  words: Uint32Array,
  index: number,
  out: Float32Array,
  at: number,
): void {
  const w = index * PIECE_RECORD_WORDS;
  const w0 = words[w] as number;
  const w1 = words[w + 1] as number;
  const w2 = words[w + 2] as number;
  const flags = words[w + 3] as number;
  eulerQuaternion(
    highHalf(w1) * PIECE_ANGLE_STEP,
    lowHalf(w2) * PIECE_ANGLE_STEP,
    highHalf(w2) * PIECE_ANGLE_STEP,
    out,
    at,
  );
  out[at + 4] = lowHalf(w0) * PIECE_TRANSLATION_STEP;
  out[at + 5] = highHalf(w0) * PIECE_TRANSLATION_STEP;
  out[at + 6] = lowHalf(w1) * PIECE_TRANSLATION_STEP;
  out[at + 7] = flags & PieceFlags.Hidden ? 1 : 0;
}

/** The rest pose of a piece: no rotation, at its offset from the parent, visible. */
export function restPiece(offset: ArrayLike<number>, out: Float32Array, at: number): void {
  out.set([0, 0, 0, 1, offset[0] as number, offset[1] as number, offset[2] as number, 0], at);
}

/**
 * Model-space transforms from piece-space ones: out[i] = out[parent[i]] · local[i]
 * (parents come before their children). The hidden flag stays the piece's own.
 */
export function composePieces(
  local: Float32Array,
  localAt: number,
  parents: Int32Array,
  out: Float32Array,
  outAt: number,
): void {
  for (let i = 0; i < parents.length; i++) {
    const l = localAt + i * TRANSFORM_FLOATS;
    const o = outAt + i * TRANSFORM_FLOATS;
    const parent = parents[i] as number;
    if (parent < 0) {
      for (let k = 0; k < TRANSFORM_FLOATS; k++) out[o + k] = local[l + k] as number;
      continue;
    }
    compose(out, outAt + parent * TRANSFORM_FLOATS, local, l, out, o);
  }
}

// c = p · l: rotation p.q·l.q, translation p.t + rotate(p.q, l.t).
function compose(
  p: Float32Array,
  pa: number,
  l: Float32Array,
  la: number,
  c: Float32Array,
  ca: number,
): void {
  const px = p[pa] as number;
  const py = p[pa + 1] as number;
  const pz = p[pa + 2] as number;
  const pw = p[pa + 3] as number;
  const lx = l[la] as number;
  const ly = l[la + 1] as number;
  const lz = l[la + 2] as number;
  const lw = l[la + 3] as number;
  const tx = l[la + 4] as number;
  const ty = l[la + 5] as number;
  const tz = l[la + 6] as number;
  // rotate(p.q, l.t) = t + 2w(u × t) + 2u × (u × t)
  const cx = py * tz - pz * ty;
  const cy = pz * tx - px * tz;
  const cz = px * ty - py * tx;
  const rx = tx + 2 * (pw * cx + (py * cz - pz * cy));
  const ry = ty + 2 * (pw * cy + (pz * cx - px * cz));
  const rz = tz + 2 * (pw * cz + (px * cy - py * cx));
  c[ca] = pw * lx + lw * px + (py * lz - pz * ly);
  c[ca + 1] = pw * ly + lw * py + (pz * lx - px * lz);
  c[ca + 2] = pw * lz + lw * pz + (px * ly - py * lx);
  c[ca + 3] = pw * lw - (px * lx + py * ly + pz * lz);
  c[ca + 4] = (p[pa + 4] as number) + rx;
  c[ca + 5] = (p[pa + 5] as number) + ry;
  c[ca + 6] = (p[pa + 6] as number) + rz;
  c[ca + 7] = l[la + 7] as number;
}

/**
 * The engine's rotation for a piece's angles (x, y, z, radians): its
 * CQuaternion::FromEulerYPR of the angles as they are (pitch x, yaw y, roll z),
 * which is what S3DModelPiece::ComposeTransform's FromEulerYPRNeg(-angles) is.
 */
export function eulerQuaternion(
  x: number,
  y: number,
  z: number,
  out: Float32Array,
  at: number,
): void {
  const sp = Math.sin(x / 2);
  const cp = Math.cos(x / 2);
  const sy = Math.sin(y / 2);
  const cy = Math.cos(y / 2);
  const sr = Math.sin(z / 2);
  const cr = Math.cos(z / 2);
  out[at] = cr * cy * sp + cp * sr * sy;
  out[at + 1] = cp * cr * sy - cy * sp * sr;
  out[at + 2] = cp * cy * sr - cr * sp * sy;
  out[at + 3] = cp * cr * cy + sp * sr * sy;
}
