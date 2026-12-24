// Whether a model's second texture has holes: texels its alpha test leaves out. Models without any are
// drawn by shaders that discard nothing, which is much cheaper (webgpu's models.ts).
import type { TextureData } from "./texture-data.ts";

const SOLID = 128; // the least alpha of a texel that is drawn

/** False only if every texel of every level is certain to be drawn. */
export function hasHoles({ format, levels }: TextureData): boolean {
  const holed = HOLED[format.replace("-srgb", "")];
  return !holed || levels.some(({ data }) => holed(data));
}

const HOLED: Record<string, (data: Uint8Array) => boolean> = {
  rgba8unorm: holedTexels,
  "bc1-rgba-unorm": holedBc1,
  "bc3-rgba-unorm": holedBc3,
};

function holedTexels(data: Uint8Array): boolean {
  for (let at = 3; at < data.length; at += 4) if ((data[at] as number) < SOLID) return true;
  return false;
}

// A block has see-through texels only if its first colour is not above its second.
function holedBc1(data: Uint8Array): boolean {
  for (let at = 0; at < data.length; at += 8) {
    const first = (data[at] as number) | ((data[at + 1] as number) << 8);
    const second = (data[at + 2] as number) | ((data[at + 3] as number) << 8);
    if (first <= second && usesFourth(data, at + 4)) return true;
  }
  return false;
}

// Whether one of a block's 16 two-bit indices, from byte `at`, is 3.
function usesFourth(data: Uint8Array, at: number): boolean {
  for (let k = at; k < at + 4; k++) {
    const row = data[k] as number;
    if ((row & (row >> 1) & 0x55) !== 0) return true;
  }
  return false;
}

// A block's alphas lie between its two ends; with the first not above the second it may have 0 too.
function holedBc3(data: Uint8Array): boolean {
  for (let at = 0; at < data.length; at += 16) {
    const [first, second] = [data[at] as number, data[at + 1] as number];
    if (first < SOLID || second < SOLID) return true;
    if (first <= second && usesZero(data, at + 2)) return true;
  }
  return false;
}

// Whether one of a block's 16 three-bit indices, from byte `at`, is 6 (alpha 0).
function usesZero(data: Uint8Array, at: number): boolean {
  for (const half of [at, at + 3]) {
    const bits =
      (data[half] as number) |
      ((data[half + 1] as number) << 8) |
      ((data[half + 2] as number) << 16);
    for (let k = 0; k < 24; k += 3) if (((bits >> k) & 7) === 6) return true;
  }
  return false;
}
