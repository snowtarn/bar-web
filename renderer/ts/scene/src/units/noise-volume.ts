// Random numbers in a small cube that repeats, which the shaders of units that differ read smoothly
// (webgpu's include/unit-variety.wgsl): one read gives four noises, much cheaper than working them out.

/** The cube's side in texels: the noise repeats after as many hills. */
export const NOISE_SIDE = 32;

/** The texels, four numbers each, the same on every machine. */
export function noiseVolume(side = NOISE_SIDE): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length: side ** 3 * 4 }, (_, i) => scrambled(i) >>> 24);
}

// An integer hash (murmur3's last steps).
function scrambled(i: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}
