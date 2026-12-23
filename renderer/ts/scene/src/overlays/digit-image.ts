// The digits as pictures for the icon atlas: the bars' font (health-bar.wgsl), white on a dark rim.
import type { IconImage } from "../units/icon-atlas.ts";

// 3 x 5 pixels, row by row from the top, the top left one in bit 14.
const FONT = [
  0x7b6f, 0x2c97, 0x73e7, 0x73cf, 0x5bc9, 0x79cf, 0x79ef, 0x7249, 0x7bef, 0x7bcf,
] as const;
const COLUMNS = 3;
const ROWS = 5;
const WHITE = [255, 255, 255, 255];
const RIM = [0, 0, 0, 200];
const CLEAR = [0, 0, 0, 0];

const isSet = (glyph: number, x: number, y: number) =>
  x >= 0 && y >= 0 && x < COLUMNS && y < ROWS && ((glyph >> (14 - y * COLUMNS - x)) & 1) === 1;

const touches = (glyph: number, x: number, y: number) =>
  [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => isSet(glyph, x + dx, y + dy)));

/** Digit 0 to 9, with room for its rim all around. */
export function digitImage(digit: number): IconImage {
  const glyph = FONT[digit] as number;
  const [width, height] = [COLUMNS + 2, ROWS + 2];
  const colourAt = (x: number, y: number) => {
    if (isSet(glyph, x, y)) return WHITE;
    return touches(glyph, x, y) ? RIM : CLEAR;
  };
  const pixels = Array.from({ length: width * height }, (_, i) =>
    colourAt((i % width) - 1, Math.floor(i / width) - 1),
  );
  return { width, height, data: Uint8Array.from(pixels.flat()) };
}
