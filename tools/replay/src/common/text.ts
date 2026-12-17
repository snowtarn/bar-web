// Text drawn into an RGB picture, for the preview cards: the glyph outlines of a bundled
// font (assets/LiberationSans-Bold-subset.ttf, SIL OFL), read by opentype.js, filled with
// anti-aliasing (the non-zero rule, four sample lines a pixel row and exact coverage along
// each). No system fonts: a card looks the same wherever it is made.
/// <reference path="./opentype.d.ts" />
import { readFileSync } from "node:fs";
import opentype, { type Font, type PathCommand } from "opentype.js";

export type Rgb = [number, number, number];

/** An RGB picture, three bytes a pixel. */
export interface Canvas {
  width: number;
  height: number;
  data: Uint8Array;
}

const FONT_FILE = new URL("../../assets/LiberationSans-Bold-subset.ttf", import.meta.url);
const SAMPLES = 4; // sample lines a pixel row
const CURVE_STEPS = 8;

let loaded: Font | undefined;

function font(): Font {
  if (!loaded) {
    const bytes = readFileSync(FONT_FILE);
    loaded = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  }
  return loaded;
}

// The text without the characters the font has no glyph for (control characters, scripts it lacks).
const drawable = (text: string) =>
  [...text].filter((c) => font().charToGlyphIndex(c) > 0 || c === " ").join("");

/** The width of `text` at `size` pixels. */
export function textWidth(text: string, size: number): number {
  return font().getAdvanceWidth(drawable(text), size);
}

/** `text` shortened with an ellipsis to fit `width` pixels at `size`. */
export function fitted(text: string, size: number, width: number): string {
  let shown = drawable(text);
  if (textWidth(shown, size) <= width) return shown;
  while (shown.length > 1 && textWidth(`${shown}…`, size) > width) shown = shown.slice(0, -1);
  return `${shown.trimEnd()}…`;
}

type Point = [number, number];

function quadratic(from: Point, c: Point, to: Point): Point[] {
  return Array.from({ length: CURVE_STEPS }, (_, i) => {
    const t = (i + 1) / CURVE_STEPS;
    const u = 1 - t;
    return [
      u * u * from[0] + 2 * u * t * c[0] + t * t * to[0],
      u * u * from[1] + 2 * u * t * c[1] + t * t * to[1],
    ];
  });
}

function cubic(from: Point, c1: Point, c2: Point, to: Point): Point[] {
  return Array.from({ length: CURVE_STEPS }, (_, i) => {
    const t = (i + 1) / CURVE_STEPS;
    const u = 1 - t;
    const at = (n: 0 | 1) =>
      u * u * u * from[n] + 3 * u * u * t * c1[n] + 3 * u * t * t * c2[n] + t * t * t * to[n];
    return [at(0), at(1)];
  });
}

// The outline as closed polygons.
function polygons(commands: PathCommand[]): Point[][] {
  const shapes: Point[][] = [];
  let at: Point = [0, 0];
  let shape: Point[] = [];
  for (const c of commands) {
    if (c.type === "M") {
      if (shape.length > 0) shapes.push(shape);
      at = [c.x, c.y];
      shape = [at];
    } else if (c.type === "L") {
      at = [c.x, c.y];
      shape.push(at);
    } else if (c.type === "Q") {
      shape.push(...quadratic(at, [c.x1, c.y1], [c.x, c.y]));
      at = [c.x, c.y];
    } else if (c.type === "C") {
      shape.push(...cubic(at, [c.x1, c.y1], [c.x2, c.y2], [c.x, c.y]));
      at = [c.x, c.y];
    }
  }
  if (shape.length > 0) shapes.push(shape);
  return shapes;
}

interface Crossing {
  x: number;
  direction: 1 | -1;
}

// Where the closed polygons cross the horizontal line at `y`, left to right.
function crossings(shapes: Point[][], y: number): Crossing[] {
  const found: Crossing[] = [];
  for (const shape of shapes) {
    for (let i = 0; i < shape.length; i++) {
      const [x0, y0] = shape[i] as Point;
      const [x1, y1] = shape[(i + 1) % shape.length] as Point;
      if (y0 <= y !== y1 <= y)
        found.push({ x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), direction: y1 > y0 ? 1 : -1 });
    }
  }
  return found.sort((a, b) => a.x - b.x);
}

// Adds the coverage of the span [from, to) to a row of pixel coverages.
function addSpan(row: Float32Array, from: number, to: number) {
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(row.length - 1, Math.floor(to));
  for (let x = start; x <= end; x++)
    row[x] = (row[x] as number) + Math.min(to, x + 1) - Math.max(from, x);
}

// The coverage (0 to 1) of each pixel of the row `y` by the shapes.
function rowCoverage(shapes: Point[][], y: number, width: number): Float32Array {
  const row = new Float32Array(width);
  for (let s = 0; s < SAMPLES; s++) {
    let winding = 0;
    let spanStart = 0;
    for (const c of crossings(shapes, y + (s + 0.5) / SAMPLES)) {
      if (winding === 0) spanStart = c.x;
      winding += c.direction;
      if (winding === 0) addSpan(row, spanStart, c.x);
    }
  }
  return row.map((v) => v / SAMPLES);
}

function blend(canvas: Canvas, x: number, y: number, colour: Rgb, alpha: number) {
  const at = (y * canvas.width + x) * 3;
  for (let c = 0; c < 3; c++)
    canvas.data[at + c] = Math.round(
      (canvas.data[at + c] as number) * (1 - alpha) + (colour[c] as number) * alpha,
    );
}

/** Draws `text` with its baseline at `y` and its left edge at `x` (pixels), `size` pixels high. */
export function drawText(
  canvas: Canvas,
  text: string,
  x: number,
  y: number,
  size: number,
  colour: Rgb,
) {
  const shapes = polygons(font().getPath(drawable(text), x, y, size).commands);
  const ys = shapes.flat().map((p) => p[1]);
  const top = Math.max(0, Math.floor(Math.min(...ys)));
  const bottom = Math.min(canvas.height - 1, Math.ceil(Math.max(...ys)));
  for (let row = top; row <= bottom; row++) {
    const coverage = rowCoverage(shapes, row, canvas.width);
    for (let column = 0; column < canvas.width; column++) {
      const alpha = coverage[column] as number;
      if (alpha > 0) blend(canvas, column, row, colour, Math.min(alpha, 1));
    }
  }
}
