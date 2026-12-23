// One level of detail of a unit model as a file of its own, made to compress well (Brotli, by the
// server): the vertices rounded to 14 bytes, each value as its difference to the vertex before,
// all values' low bytes together, then their high bytes, and so on.
//   header   "BWLV", vertex count, index count (u32), elmos per step of a position (f32)
//   16 bits  x, y, z, the texture's u in steps of 1/16384, v in steps of 1/65535
//   8 bits   the normal on an octahedron (2), the shade BAR keeps in the fraction of
//            u * 16384, the piece
//   indices  how far each is below the next one not used yet (3 bytes)
import { AssetError } from "./errors.ts";

/** Words per vertex: position, normal, texture coordinates (floats), piece (u32): the scene's MESH_VERTEX_FLOATS. */
export const LEVEL_VERTEX_WORDS = 9;

export interface LevelMesh {
  /** LEVEL_VERTEX_WORDS words per vertex. */
  vertices: Float32Array;
  indices: Uint16Array | Uint32Array;
}

const MAGIC = 0x564c5742; // "BWLV"
const HEADER = 16;
const WIDE = 5; // 16-bit values per vertex
const NARROW = 4; // 8-bit ones
const VERTEX_BYTES = WIDE * 2 + NARROW;
const INDEX_BYTES = 3;
const U_STEPS = 16384;
const V_STEPS = 65535;
const POSITION_STEPS = 32767;
const NORMAL_STEPS = 127;
const SHADE_STEPS = 255;

type Rounded = { wide: Int32Array; narrow: Int32Array };

/** The file of a level. */
export function writeLevel(mesh: LevelMesh): Uint8Array {
  const count = mesh.vertices.length / LEVEL_VERTEX_WORDS;
  const step = positionStep(mesh.vertices);
  const body = HEADER + count * VERTEX_BYTES;
  const bytes = new Uint8Array(body + mesh.indices.length * INDEX_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, count, true);
  view.setUint32(8, mesh.indices.length, true);
  view.setFloat32(12, step, true);
  const { wide, narrow } = rounded(mesh.vertices, view.getFloat32(12, true));
  for (let k = 0; k < WIDE; k++)
    putDifferences(wide, k, WIDE, bytes.subarray(HEADER + k * 2 * count), count, 2);
  for (let k = 0; k < NARROW; k++)
    putDifferences(narrow, k, NARROW, bytes.subarray(HEADER + (WIDE * 2 + k) * count), count, 1);
  putIndices(mesh.indices, bytes.subarray(body));
  return bytes;
}

/** The level in a file. Throws `AssetError` on anything that is none. */
export function readLevel(bytes: Uint8Array): LevelMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEADER || view.getUint32(0, true) !== MAGIC)
    throw new AssetError("level: not a level of detail");
  const count = view.getUint32(4, true);
  const indexCount = view.getUint32(8, true);
  const body = HEADER + count * VERTEX_BYTES;
  if (bytes.length !== body + indexCount * INDEX_BYTES || indexCount % 3 !== 0)
    throw new AssetError(
      `level: ${bytes.length} bytes for ${count} vertices, ${indexCount} indices`,
    );
  const wide = new Int32Array(count * WIDE);
  const narrow = new Int32Array(count * NARROW);
  for (let k = 0; k < WIDE; k++)
    takeDifferences(wide, k, WIDE, bytes.subarray(HEADER + k * 2 * count), count, 2);
  for (let k = 0; k < NARROW; k++)
    takeDifferences(narrow, k, NARROW, bytes.subarray(HEADER + (WIDE * 2 + k) * count), count, 1);
  return {
    vertices: exact({ wide, narrow }, count, view.getFloat32(12, true)),
    indices: takeIndices(bytes.subarray(body), indexCount, count),
  };
}

function positionStep(vertices: Float32Array): number {
  let most = 0;
  for (let at = 0; at < vertices.length; at += LEVEL_VERTEX_WORDS)
    for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(vertices[at + k] as number));
  // a little more, as the step is stored in 32 bits
  return (most * 1.000001) / POSITION_STEPS || 1;
}

function rounded(vertices: Float32Array, step: number): Rounded {
  const count = vertices.length / LEVEL_VERTEX_WORDS;
  const pieces = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const wide = new Int32Array(count * WIDE);
  const narrow = new Int32Array(count * NARROW);
  for (let i = 0; i < count; i++) {
    const at = i * LEVEL_VERTEX_WORDS;
    const value = (k: number) => vertices[at + k] as number;
    for (let k = 0; k < 3; k++) wide[i * WIDE + k] = Math.round(value(k) / step);
    const u = clamp(value(6), 0, 4) * U_STEPS; // 16 bits hold up to 4
    const whole = Math.min(Math.floor(u), 0xffff);
    wide[i * WIDE + 3] = whole;
    wide[i * WIDE + 4] = Math.round(clamp(value(7), 0, 1) * V_STEPS);
    const [a, b] = octahedral(value(3), value(4), value(5));
    narrow[i * NARROW] = a;
    narrow[i * NARROW + 1] = b;
    narrow[i * NARROW + 2] = Math.floor((u - whole) * (SHADE_STEPS + 1));
    narrow[i * NARROW + 3] = pieces[at + 8] as number;
  }
  return { wide, narrow };
}

function exact({ wide, narrow }: Rounded, count: number, step: number): Float32Array {
  const vertices = new Float32Array(count * LEVEL_VERTEX_WORDS);
  const pieces = new Uint32Array(vertices.buffer);
  for (let i = 0; i < count; i++) {
    const at = i * LEVEL_VERTEX_WORDS;
    for (let k = 0; k < 3; k++) vertices[at + k] = signed16(wide[i * WIDE + k] as number) * step;
    putNormal(vertices, at + 3, narrow[i * NARROW] as number, narrow[i * NARROW + 1] as number);
    const shade = ((narrow[i * NARROW + 2] as number) + 0.5) / (SHADE_STEPS + 1);
    vertices[at + 6] = ((wide[i * WIDE + 3] as number) + shade) / U_STEPS;
    vertices[at + 7] = (wide[i * WIDE + 4] as number) / V_STEPS;
    pieces[at + 8] = narrow[i * NARROW + 3] as number;
  }
  return vertices;
}

// A direction as two numbers: the octahedron |x| + |y| + |z| = 1 unfolded onto a square.
function octahedral(x: number, y: number, z: number): [number, number] {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z);
  if (sum === 0) return [0, NORMAL_STEPS]; // up
  const [a, b] = z >= 0 ? [x / sum, y / sum] : folded(x / sum, y / sum);
  return [Math.round(a * NORMAL_STEPS), Math.round(b * NORMAL_STEPS)];
}

const folded = (a: number, b: number): [number, number] => [
  (1 - Math.abs(b)) * (a < 0 ? -1 : 1),
  (1 - Math.abs(a)) * (b < 0 ? -1 : 1),
];

function putNormal(out: Float32Array, at: number, first: number, second: number): void {
  let [x, y] = [signed8(first) / NORMAL_STEPS, signed8(second) / NORMAL_STEPS];
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) [x, y] = folded(x, y);
  const length = Math.hypot(x, y, z);
  out[at] = x / length;
  out[at + 1] = y / length;
  out[at + 2] = z / length;
}

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const signed16 = (x: number) => (x << 16) >> 16;
const signed8 = (x: number) => (x << 24) >> 24;
// Small differences of either sign as small numbers: 0, -1, 1, -2, 2 as 0, 1, 2, 3, 4.
const zigzag = (x: number) => (x << 1) ^ (x >> 31);
const unzigzag = (x: number) => (x >>> 1) ^ -(x & 1);

// Every `stride`-th value from `k` on, as its difference to the one before, in `size` bytes.
function putDifferences(
  values: Int32Array,
  k: number,
  stride: number,
  out: Uint8Array,
  count: number,
  size: 1 | 2,
): void {
  const signed = size === 2 ? signed16 : signed8;
  let before = 0;
  for (let i = 0; i < count; i++) {
    const value = values[i * stride + k] as number;
    const code = zigzag(signed(value - before));
    out[i] = code & 0xff;
    if (size === 2) out[count + i] = (code >> 8) & 0xff;
    before = value;
  }
}

function takeDifferences(
  values: Int32Array,
  k: number,
  stride: number,
  bytes: Uint8Array,
  count: number,
  size: 1 | 2,
): void {
  const mask = size === 2 ? 0xffff : 0xff;
  let value = 0;
  for (let i = 0; i < count; i++) {
    const high = size === 2 ? (bytes[count + i] as number) << 8 : 0;
    value = (value + unzigzag((bytes[i] as number) | high)) & mask;
    values[i * stride + k] = value;
  }
}

function putIndices(indices: ArrayLike<number>, out: Uint8Array): void {
  const n = indices.length;
  let next = 0;
  for (let i = 0; i < n; i++) {
    const index = indices[i] as number;
    if (index > next) throw new AssetError("level: vertices are not in the order of their use");
    const below = next - index;
    for (let k = 0; k < INDEX_BYTES; k++) out[k * n + i] = (below >> (8 * k)) & 0xff;
    if (index === next) next++;
  }
}

function takeIndices(bytes: Uint8Array, n: number, vertices: number): Uint16Array | Uint32Array {
  const indices = vertices <= 0x10000 ? new Uint16Array(n) : new Uint32Array(n);
  let next = 0;
  for (let i = 0; i < n; i++) {
    let below = 0;
    for (let k = 0; k < INDEX_BYTES; k++) below |= (bytes[k * n + i] as number) << (8 * k);
    const index = next - below;
    if (index < 0 || index >= vertices)
      throw new AssetError(`level: index ${index} is out of range`);
    indices[i] = index;
    if (index === next) next++;
  }
  return indices;
}
