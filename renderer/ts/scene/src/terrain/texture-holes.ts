// Whether a model's second texture has holes: texels its alpha test leaves out. Models without any are
// drawn by shaders that discard nothing, which is much cheaper (webgpu's models.ts).
import type { TextureData, TextureLevelData } from "./texture-data.ts";

const SOLID = 128; // the least alpha of a texel that is drawn

/** False only if every texel of every level is certain to be drawn. */
export function hasHoles({ format, levels }: TextureData): boolean {
  const holed = HOLED[format.replace("-srgb", "")];
  return !holed || levels.some((level) => holed(level.data, texelsOf(level)));
}

/** Whether level data has holes; `texels`: which of a block's 16 texels count. */
type Holed = (data: Uint8Array, texels: readonly number[]) => boolean;

const HOLED: Record<string, Holed> = {
  rgba8unorm: holedTexels,
  "bc1-rgba-unorm": holedBc1,
  "bc3-rgba-unorm": holedBc3,
};

const BLOCK = Array.from({ length: 16 }, (_, i) => i);

// The texels of a level's blocks that lie in it: all but in the smallest levels, whose files hold anything beyond.
function texelsOf({ width, height }: TextureLevelData): number[] {
  return BLOCK.filter((i) => i % 4 < width && i >> 2 < height);
}

function holedTexels(data: Uint8Array): boolean {
  for (let at = 3; at < data.length; at += 4) if ((data[at] as number) < SOLID) return true;
  return false;
}

// A block has see-through texels, those of index 3, only if its first colour is not above its second.
function holedBc1(data: Uint8Array, texels: readonly number[]): boolean {
  const view = viewOf(data);
  for (let at = 0; at < data.length; at += 8) {
    if (view.getUint16(at, true) > view.getUint16(at + 2, true)) continue;
    const indices = view.getUint32(at + 4, true);
    if (texels.some((i) => ((indices >>> (2 * i)) & 3) === 3)) return true;
  }
  return false;
}

// Neighbouring blocks are often the same: only the first of them is looked at.
function holedBc3(data: Uint8Array, texels: readonly number[]): boolean {
  const view = viewOf(data);
  let [last, lastIndices] = [-1, -1];
  for (let at = 0; at < data.length; at += 16) {
    const ends = view.getUint32(at, true); // and the first 16 bits of the indices
    const indices = view.getUint32(at + 4, true);
    if (ends === last && indices === lastIndices) continue;
    if (holedAlphas(ends, indices, texels)) return true;
    [last, lastIndices] = [ends, indices];
  }
  return false;
}

// Whether a texel's three-bit index chooses an alpha that is not drawn; the block's first 8 bytes are
// its two ends, then the indices.
function holedAlphas(low: number, high: number, texels: readonly number[]): boolean {
  const [first, second] = [low & 255, (low >>> 8) & 255];
  if (first > second && second >= SOLID) return false;
  const halves = [(low >>> 16) | ((high & 255) << 16), high >>> 8];
  return texels.some((i) => {
    const index = ((halves[i >> 3] as number) >>> (3 * (i & 7))) & 7;
    return alphaOf(index, first, second) < SOLID;
  });
}

// What an index chooses: an end, a step between the ends or, with the first not above the second, 0 or 255.
function alphaOf(index: number, first: number, second: number): number {
  if (index === 0) return first;
  if (index === 1) return second;
  const steps = first > second ? 7 : 5;
  if (index > steps) return index === 6 ? 0 : 255;
  return ((steps + 1 - index) * first + (index - 1) * second) / steps;
}

function viewOf({ buffer, byteOffset, byteLength }: Uint8Array): DataView {
  return new DataView(buffer, byteOffset, byteLength);
}
