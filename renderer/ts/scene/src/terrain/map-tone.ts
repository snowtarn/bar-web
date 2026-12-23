// How much a map's picture is lifted (a look being tried out, Quality.look): from the mean
// colour of its land in the minimap, lit as the ground is.

export interface MapTone {
  /** The exponent of the curve 1 - (1 - x)^lift; 1: as it is. */
  lift: number;
  /** The map's mean brightness after it. */
  middle: number;
  /** How much contrast it gets around that. */
  contrast: number;
}

/** The brightness that maps are lifted towards, and how far. */
const TARGET = 0.38;
const SHARE = 0.75;
const MOST = 2;
/** Brightness, 0 to 1 per channel. */
export const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The tone of a map whose lit ground is `brightness` on average and varies by `spread` of it. */
export function mapTone(brightness: number, spread: number): MapTone {
  const mean = Math.min(Math.max(brightness, 0.02), 0.95);
  const wanted = mean < TARGET ? mean + (TARGET - mean) * SHARE : mean;
  const lift = Math.min(Math.log(1 - wanted) / Math.log(1 - mean), MOST);
  const contrast = Math.min(Math.max(0.95 - spread * 1.6, 0.2), 0.7);
  return { lift, middle: 1 - (1 - mean) ** lift, contrast };
}

const channels = (rgb565: number): [number, number, number] => [
  (rgb565 >> 11) / 31,
  ((rgb565 >> 5) & 63) / 63,
  (rgb565 & 31) / 31,
];

/**
 * The mean brightness and its standard deviation of the BC1 level `data`, `across` blocks a side, by the two colours of
 * each block; only blocks whose middle (0 to 1 across the map) `counts`.
 */
export function bc1Brightness(
  data: Uint8Array,
  across: number,
  counts: (u: number, v: number) => boolean,
): { mean: number; spread: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let sum = 0;
  let squares = 0;
  let blocks = 0;
  for (let i = 0; i < across * across; i++) {
    if (!counts(((i % across) + 0.5) / across, (Math.floor(i / across) + 0.5) / across)) continue;
    for (const at of [0, 2]) {
      const brightness = luma(...channels(view.getUint16(i * 8 + at, true)));
      sum += brightness / 2;
      squares += brightness ** 2 / 2;
    }
    blocks++;
  }
  const mean = sum / Math.max(blocks, 1);
  return { mean, spread: Math.sqrt(Math.max(squares / Math.max(blocks, 1) - mean ** 2, 0)) };
}
