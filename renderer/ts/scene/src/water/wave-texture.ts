// The water's wave normal texture, made once at start-up as the engine's
// BumpWater loads one (bitmaps/waterbump.png, 4 x 4 tiles of waves): a tile
// that repeats seamlessly, its texels the surface's normal as
// (x, horizontal z, up) in 0 to 1. The shaders read it at four scales,
// 0.9 times as strong each finer one (water-over.wgsl waveNormal). Here its
// heights are three octaves of periodic value noise, so no engine file is
// needed; the texture comes with the mip levels the engine's has.
import type { TextureData, TextureLevelData } from "../terrain/texture-data.ts";

/** The texture's side in texels. */
export const WAVE_TEXTURE_SIZE = 256;
/** The root mean square of the horizontal slope a texel leans: the engine's four summed octaves lean 0.07. */
export const WAVE_SLOPE = 0.14;
const CELLS = [8, 16, 32]; // the noise lattice's cells to a side, by octave
const STRENGTHS = [1, 0.6, 0.3];

/** A hash of a lattice point to 0..1 (an integer hash, the same on every machine). */
function lattice(seed: number, x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Periodic value noise: `cells` lattice cells across the unit square, (u, v) in 0..1. */
function noise(seed: number, cells: number, u: number, v: number): number {
  const [x, y] = [u * cells, v * cells];
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [quintic(x - ix), quintic(y - iy)];
  const at = (dx: number, dy: number) => lattice(seed, (ix + dx) % cells, (iy + dy) % cells);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
  return top + (bottom - top) * fy;
}

function heights(size: number): Float32Array {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let sum = 0;
      CELLS.forEach((cells, i) => {
        sum += (STRENGTHS[i] as number) * noise(i, cells, x / size, y / size);
      });
      h[y * size + x] = sum;
    }
  return h;
}

/** The texels' slopes (x and z) from the heights' central differences, wrapping, scaled to WAVE_SLOPE. */
function slopes(h: Float32Array, size: number): Float32Array {
  const s = new Float32Array(size * size * 2);
  const at = (x: number, y: number) =>
    h[((y + size) % size) * size + ((x + size) % size)] as number;
  let squares = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [dx, dz] = [at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)];
      s[(y * size + x) * 2] = dx;
      s[(y * size + x) * 2 + 1] = dz;
      squares += dx * dx + dz * dz;
    }
  const scale = WAVE_SLOPE / Math.sqrt(squares / (size * size));
  return s.map((v) => v * scale);
}

function encode(slope: Float32Array, size: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const [x, z] = [slope[i * 2] as number, slope[i * 2 + 1] as number];
    const length = Math.hypot(x, z, 1);
    const texel = [x / length, z / length, 1 / length, 0];
    texel.forEach((c, k) => {
      data[i * 4 + k] = k === 3 ? 255 : Math.round((c * 0.5 + 0.5) * 255);
    });
  }
  return data;
}

/** The next level: each texel the mean of four (the way the engine's mip levels are made). */
function halved(data: Uint8Array, size: number): Uint8Array {
  const half = size / 2;
  const out = new Uint8Array(half * half * 4);
  for (let y = 0; y < half; y++)
    for (let x = 0; x < half; x++)
      for (let k = 0; k < 4; k++) {
        const at = (dx: number, dy: number) =>
          data[((2 * y + dy) * size + 2 * x + dx) * 4 + k] as number;
        out[(y * half + x) * 4 + k] = Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
      }
  return out;
}

function level(data: Uint8Array, size: number): TextureLevelData {
  return { width: size, height: size, data, bytesPerRow: size * 4, rowsPerImage: size };
}

let made: TextureData | null = null;

/** The wave texture. Made at the first call, which a page makes while it still loads. */
export function waveTexture(): TextureData {
  made ??= makeWaveTexture();
  return made;
}

/** The wave texture, every mip level down to one texel. */
export function makeWaveTexture(size: number = WAVE_TEXTURE_SIZE): TextureData {
  let data = encode(slopes(heights(size), size), size);
  const levels = [level(data, size)];
  for (let side = size; side > 1; side /= 2) {
    data = halved(data, side);
    levels.push(level(data, side / 2));
  }
  return { format: "rgba8unorm", levels };
}
