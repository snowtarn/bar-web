// How much a map's picture is lifted (a look being tried out, Quality.look): from the mean
// colour of its land in the minimap, lit as the ground is.

export interface MapTone {
  /** The share of its light the ground gets. */
  exposure: number;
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
/** A red or orange ground glares when bright: it gets less light where it is over this brightness, and is lifted less by this share. */
const WARM_MOST = 0.32;
const WARM_CALMED = 0.8;
/** How far red is over green, as a share of red, where a ground starts to count as warm and where it is all warm. */
const WARM_FROM = 0.08;
const WARM_TO = 0.3;
/** Brightness, 0 to 1 per channel. */
export const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How warm a ground with this much red and green in its mean colour is, 0 to 1. */
export function warmth(red: number, green: number): number {
  const over = (red - green) / Math.max(red, 1e-3);
  return Math.min(Math.max((over - WARM_FROM) / (WARM_TO - WARM_FROM), 0), 1);
}

/** The tone of a map whose lit ground is `brightness` on average, varies by `spread` of it and is `warm`. */
export function mapTone(brightness: number, spread: number, warm: number): MapTone {
  const exposure = 1 - warm * (1 - Math.min(WARM_MOST / brightness, 1));
  const mean = Math.min(Math.max(brightness * exposure, 0.02), 0.95);
  const share = SHARE * (1 - WARM_CALMED * warm);
  const wanted = mean + Math.max(TARGET - mean, 0) * share;
  const lift = Math.min(Math.log(1 - wanted) / Math.log(1 - mean), MOST);
  const contrast = Math.min(Math.max(0.95 - spread * 1.6, 0.2), 0.7);
  return { exposure, lift, middle: 1 - (1 - mean) ** lift, contrast };
}

const channels = (rgb565: number): [number, number, number] => [
  (rgb565 >> 11) / 31,
  ((rgb565 >> 5) & 63) / 63,
  (rgb565 & 31) / 31,
];

/**
 * The mean brightness, its standard deviation and the warmth of the BC1 level `data`, `across` blocks a side, by the two colours of
 * each block; only blocks whose middle (0 to 1 across the map) `counts`.
 */
export function bc1Brightness(
  data: Uint8Array,
  across: number,
  counts: (u: number, v: number) => boolean,
): { mean: number; spread: number; warm: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let sum = 0;
  let squares = 0;
  let red = 0;
  let green = 0;
  let blocks = 0;
  for (let i = 0; i < across * across; i++) {
    if (!counts(((i % across) + 0.5) / across, (Math.floor(i / across) + 0.5) / across)) continue;
    for (const at of [0, 2]) {
      const [r, g, b] = channels(view.getUint16(i * 8 + at, true));
      const brightness = luma(r, g, b);
      red += r;
      green += g;
      sum += brightness / 2;
      squares += brightness ** 2 / 2;
    }
    blocks++;
  }
  const mean = sum / Math.max(blocks, 1);
  const spread = Math.sqrt(Math.max(squares / Math.max(blocks, 1) - mean ** 2, 0));
  return { mean, spread, warm: warmth(red, green) };
}
