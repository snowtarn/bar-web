// A map's heights in files of their own (docs/recorded-stream.md, "Height files"), shared by
// every recording on the map: each height quantised to 16 bits over the map's own range (an
// offset and a step), stored as its difference from the plane through its left, upper and
// upper-left neighbours, compressed by the storage (Brotli). The full file has every vertex;
// the coarse file every COARSE_STRIDE-th vertex of each row and column (the last row and column
// kept), with the full file's offset and step, so that its heights are the full file's there.

const HEIGHTS_MAGIC = 0x48485242; // "BRHH"
const HEIGHTS_VERSION = 1;
const HEADER_WORDS = 9;
const MAX_LEVEL = 0xffff;

/** Vertices between the coarse file's samples, along a row and along a column. */
export const COARSE_STRIDE = 4;
const MAX_STRIDE = 64;

/** A map's heights quantised: `levels` row by row, a height `offset + level * step`. */
export interface Quantised {
  width: number;
  height: number;
  offset: number; // a float32
  step: number; // a float32
  levels: Uint16Array;
}

/** Heights at every `stride`-th vertex of a map of mapWidth by mapHeight vertices. */
export interface HeightGrid extends Quantised {
  mapWidth: number;
  mapHeight: number;
  stride: number;
}

/** The height of `level`, exactly as the reader computes it. */
export function heightOf(q: Quantised, level: number): number {
  return Math.fround(q.offset + level * q.step);
}

/** Heights quantised to 16 bits over their own range. */
export function quantise(heights: Float32Array, width: number, height: number): Quantised {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const h of heights) {
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  const offset = Math.fround(min);
  const step = Math.fround((max - min) / MAX_LEVEL);
  const levelOf = (h: number) =>
    step === 0 ? 0 : Math.min(MAX_LEVEL, Math.max(0, Math.round((h - offset) / step)));
  return { width, height, offset, step, levels: Uint16Array.from(heights, levelOf) };
}

/** The heights the levels stand for. */
export function heightsOf(q: Quantised): Float32Array {
  return Float32Array.from(q.levels, (level) => heightOf(q, level));
}

const samplesAlong = (size: number, stride: number) => Math.ceil((size - 1) / stride) + 1;

/** The places of the samples along `size` vertices: every `stride`-th, and the last. */
export function samplePlaces(size: number, stride: number): number[] {
  const places: number[] = [];
  for (let at = 0; at < size; at += stride) places.push(at);
  if (places.at(-1) !== size - 1) places.push(size - 1);
  return places;
}

/** The whole map's heights as a grid of every vertex. */
export function fullGrid(q: Quantised): HeightGrid {
  return { ...q, mapWidth: q.width, mapHeight: q.height, stride: 1 };
}

/** Every COARSE_STRIDE-th vertex of each row and column, the last ones kept. */
export function coarseGrid(q: Quantised): HeightGrid {
  const xs = samplePlaces(q.width, COARSE_STRIDE);
  const zs = samplePlaces(q.height, COARSE_STRIDE);
  const levels = new Uint16Array(xs.length * zs.length);
  let i = 0;
  for (const z of zs) for (const x of xs) levels[i++] = q.levels[z * q.width + x] as number;
  return {
    width: xs.length,
    height: zs.length,
    offset: q.offset,
    step: q.step,
    levels,
    mapWidth: q.width,
    mapHeight: q.height,
    stride: COARSE_STRIDE,
  };
}

// The plane through the left, upper and upper-left neighbours (the left one in the first row,
// the upper one in the first column, 0 for the first vertex).
function predicted(levels: Uint16Array, width: number, at: number): number {
  const x = at % width;
  if (at < width) return x === 0 ? 0 : (levels[at - 1] as number);
  if (x === 0) return levels[at - width] as number;
  return (
    (levels[at - 1] as number) + (levels[at - width] as number) - (levels[at - width - 1] as number)
  );
}

/** A grid's file, before the storage's compression. */
export function encodeHeightGrid(g: HeightGrid): Uint8Array {
  const bytes = new Uint8Array(HEADER_WORDS * 4 + g.levels.length * 2);
  const view = new DataView(bytes.buffer);
  const words = [HEIGHTS_MAGIC, HEIGHTS_VERSION, g.mapWidth, g.mapHeight, g.stride];
  words.push(g.width, g.height);
  words.forEach((w, i) => {
    view.setUint32(i * 4, w, true);
  });
  view.setFloat32(28, g.offset, true);
  view.setFloat32(32, g.step, true);
  for (let at = 0; at < g.levels.length; at++) {
    const residual = (g.levels[at] as number) - predicted(g.levels, g.width, at);
    view.setInt16(HEADER_WORDS * 4 + at * 2, (residual << 16) >> 16, true);
  }
  return bytes;
}

/** A file's grid: samples as far apart as a map of this size needs them, each with its height. */
function checkGrid(g: Omit<HeightGrid, "levels" | "offset" | "step">, bytes: number): void {
  const { mapWidth, mapHeight, stride, width, height } = g;
  if (bytes !== HEADER_WORDS * 4 + width * height * 2)
    throw new Error(`a heights file of ${width} x ${height} is not ${bytes} bytes`);
  const fits =
    stride >= 1 &&
    stride <= MAX_STRIDE &&
    width === samplesAlong(mapWidth, stride) &&
    height === samplesAlong(mapHeight, stride);
  if (!fits)
    throw new Error(
      `${width} x ${height} heights for ${mapWidth} x ${mapHeight}, one in ${stride}`,
    );
}

export function decodeHeightGrid(bytes: Uint8Array): HeightGrid {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (i: number) => view.getUint32(i * 4, true);
  if (bytes.length < HEADER_WORDS * 4 || word(0) !== HEIGHTS_MAGIC)
    throw new Error("not a heights file (magic)");
  if (word(1) !== HEIGHTS_VERSION) throw new Error(`heights file version ${word(1)}`);
  const [mapWidth, mapHeight, stride, width, height] = [
    word(2),
    word(3),
    word(4),
    word(5),
    word(6),
  ];
  checkGrid({ mapWidth, mapHeight, stride, width, height }, bytes.length);
  const levels = new Uint16Array(width * height);
  for (let at = 0; at < levels.length; at++) {
    const residual = view.getInt16(HEADER_WORDS * 4 + at * 2, true);
    levels[at] = (predicted(levels, width, at) + residual) & MAX_LEVEL;
  }
  const offset = view.getFloat32(28, true);
  const step = view.getFloat32(32, true);
  return { mapWidth, mapHeight, stride, width, height, offset, step, levels };
}

// Where `at` falls between two samples: the samples' indices and the weight of the second.
function between(places: number[], at: number): [number, number, number] {
  let i = 0;
  while (i < places.length - 2 && (places[i + 1] as number) <= at) i++;
  const from = places[i] as number;
  const to = places[i + 1] ?? from;
  return [i, Math.min(i + 1, places.length - 1), to === from ? 0 : (at - from) / (to - from)];
}

/** The map's heights at every vertex: a coarse grid's between its samples as bilinear planes. */
export function mapHeights(g: HeightGrid): Float32Array {
  const heights = heightsOf(g);
  if (g.stride === 1) return heights;
  const xs = samplePlaces(g.mapWidth, g.stride);
  const zs = samplePlaces(g.mapHeight, g.stride);
  const out = new Float32Array(g.mapWidth * g.mapHeight);
  const xAt = Array.from({ length: g.mapWidth }, (_, x) => between(xs, x));
  for (let z = 0; z < g.mapHeight; z++) {
    const [z0, z1, tz] = between(zs, z);
    for (let x = 0; x < g.mapWidth; x++) {
      const [x0, x1, tx] = xAt[x] as [number, number, number];
      const h = (zi: number, xi: number) => heights[zi * xs.length + xi] as number;
      const top = h(z0, x0) + (h(z0, x1) - h(z0, x0)) * tx;
      const bottom = h(z1, x0) + (h(z1, x1) - h(z1, x0)) * tx;
      out[z * g.mapWidth + x] = top + (bottom - top) * tz;
    }
  }
  return out;
}
