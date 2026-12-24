// Whether a level's paint is where the full model's is: both are drawn with nothing but their
// colour texture from a few sides, at the distance the level's error is for, and compared.
import { bcDecoder, readDds } from "../../../renderer/ts/assets/src/index.ts";
import type { LevelMesh } from "../../../renderer/ts/assets/src/level-file.ts";
import {
  LEVEL_VERTEX_WORDS,
  readLevel,
  writeLevel,
} from "../../../renderer/ts/assets/src/level-file.ts";
import type { LooksRight } from "./make-levels.ts";
import type { Point } from "./points.ts";

/** A texture's mips, the largest first: RGBA8, alpha is where the team's colour goes. */
export interface Paint {
  mips: readonly { width: number; height: number; data: Uint8Array }[];
  /** Texels per elmo of the largest, on average. */
  texelsPerElmo: number;
}

/** How a level's paint differs from the full model's. */
export interface PaintDifference {
  /** The part of the team's colour that is missing or too much (0: as much as there was). */
  team: number;
  /** How far the mean colour is off (0..255). */
  colour: number;
  /** The part of the picture that is clearly another colour. */
  spots: number;
}

/** The most a level may differ: beyond it markings are seen to vanish or to change colour. */
export const PAINT_LIMITS: PaintDifference = { team: 0.2, colour: 3, spots: 0.18 };

/** A picture is compared in cells of this many errors a side: two CSS pixels. */
const CELL = 2;
/** Samples along a cell's side. */
const SAMPLES = 4;
/** The most samples along a picture's side: a large model's fine levels are compared less finely. */
const MOST_SAMPLES = 512;
/** A cell this far off in one channel is clearly another colour (0..255): sunlight nearly doubles it. */
const CLEARLY = 16;
/** Seen from above, as one plays, from four sides and straight down. */
const VIEWS: readonly Point[] = [
  [0, 1, 0.01],
  [0.6, 0.8, 0.6],
  [-0.6, 0.8, 0.6],
  [0.6, 0.8, -0.6],
  [-0.6, 0.8, -0.6],
];
const CHANNELS = 5; // red, green, blue, the team's share, how much of the cell is covered

export function readPaint(dds: Uint8Array, texelsPerElmo: number): Paint {
  const texture = readDds(dds);
  const decode = bcDecoder(texture.format);
  if (!decode) throw new Error(`paint: no decoder for ${texture.format}`);
  const mips = texture.levels.map((level) => {
    const { width, height, data } = decode(level);
    return { width, height, data };
  });
  return { mips, texelsPerElmo };
}

/** Compares levels of `full`, whose pieces are at `places`, with it. */
export function paintCheck(full: LevelMesh, places: readonly Point[], paint: Paint) {
  const inPlace = posed(full, places);
  const views = VIEWS.map((towards) => viewOf(inPlace, towards));
  const pictures = (mesh: Posed, error: number) =>
    joined(views.map((view) => drawn(mesh, view, cellFor(view, error), paint)));
  const fulls = new Map<number, Float32Array>(); // by error
  return (level: LevelMesh & { error: number }): PaintDifference => {
    const { error } = level;
    const seen = fulls.get(error) ?? pictures(inPlace, error);
    fulls.set(error, seen);
    return difference(seen, pictures(posed(level, places), error));
  };
}

const cellFor = (view: View, error: number) =>
  Math.max(error * CELL, (view.side * SAMPLES) / MOST_SAMPLES);

/** `part` of the limits: less than 1 for a model whose markings are seen to go within them. */
export const withinLimits = ({ team, colour, spots }: PaintDifference, part = 1): boolean =>
  team <= PAINT_LIMITS.team * part &&
  colour <= PAINT_LIMITS.colour * part &&
  spots <= PAINT_LIMITS.spots * part;

/** The test makeLevels needs: of the level as its file holds it, rounded. */
export function paintedRight(check: ReturnType<typeof paintCheck>, part = 1): LooksRight {
  return (level) =>
    withinLimits(check({ ...readLevel(writeLevel(level)), error: level.error }), part);
}

/** Cells of CHANNELS values each, both pictures' in the same order. */
export function difference(full: Float32Array, level: Float32Array): PaintDifference {
  const [a, b] = [sums(full), sums(level)];
  const covered = (sum: Float64Array) => Math.max(sum[4] as number, 1e-6);
  const apart = [0, 1, 2].map((k) =>
    Math.abs((a[k] as number) / covered(a) - (b[k] as number) / covered(b)),
  );
  // A model with next to none of the team's colour has none to lose.
  const team = Math.abs((a[3] as number) - (b[3] as number));
  return {
    team: team / Math.max(a[3] as number, covered(a) * 0.02),
    colour: Math.max(...apart),
    spots: clearlyOff(full, level) / covered(a),
  };
}

function sums(cells: Float32Array): Float64Array {
  const sum = new Float64Array(CHANNELS);
  cells.forEach((value, i) => {
    sum[i % CHANNELS] = (sum[i % CHANNELS] as number) + value;
  });
  return sum;
}

// How many cells are clearly another colour, the team's share counting as one.
function clearlyOff(full: Float32Array, level: Float32Array): number {
  let off = 0;
  for (let i = 0; i < full.length; i += CHANNELS) {
    const apart = (k: number) => Math.abs((full[i + k] as number) - (level[i + k] as number));
    if (Math.max(apart(0), apart(1), apart(2), apart(3) * 255) > CLEARLY) off++;
  }
  return off;
}

function joined(parts: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

interface Posed {
  points: Float32Array; // x, y, z, u, v per vertex
  indices: ArrayLike<number>;
}

function posed({ vertices, indices }: LevelMesh, places: readonly Point[]): Posed {
  const pieceAt = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const count = vertices.length / LEVEL_VERTEX_WORDS;
  const points = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    const at = i * LEVEL_VERTEX_WORDS;
    const place = places[pieceAt[at + 8] as number] as Point;
    for (let k = 0; k < 3; k++)
      points[i * 5 + k] = (vertices[at + k] as number) + (place[k] as number);
    points.set(vertices.subarray(at + 6, at + 8), i * 5 + 3);
  }
  return { points, indices };
}

interface View {
  right: Point;
  up: Point;
  towards: Point;
  /** The picture's lowest corner and its side, elmos. */
  low: readonly [number, number];
  side: number;
}

const dot = (a: Point, x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z;

const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function unit([x, y, z]: Point): Point {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

// The view along `towards` that holds the whole model.
function viewOf(mesh: Posed, direction: Point): View {
  const towards = unit(direction);
  const right = unit(cross([0, 1, 0], towards));
  const up = cross(towards, right);
  const [left, width] = extent(mesh, right);
  const [bottom, height] = extent(mesh, up);
  return { right, up, towards, low: [left, bottom], side: Math.max(width, height) };
}

// Where the mesh begins along an axis, and how far it goes.
function extent({ points, indices }: Posed, axis: Point): [number, number] {
  let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (let i = 0; i < indices.length; i++) {
    const at = (indices[i] as number) * 5;
    const along = dot(
      axis,
      points[at] as number,
      points[at + 1] as number,
      points[at + 2] as number,
    );
    low = Math.min(low, along);
    high = Math.max(high, along);
  }
  return [low, high - low];
}

// The mean paint of each cell of the picture.
function drawn(mesh: Posed, view: View, cell: number, paint: Paint): Float32Array {
  const across = Math.ceil(view.side / cell) + 1;
  const step = cell / SAMPLES;
  const wide = across * SAMPLES;
  const seen = nearest(mesh, view, step, wide);
  const mip = mipFor(paint, 1 / step);
  const cells = new Float32Array(across * across * CHANNELS);
  for (let at = 0; at < wide * wide; at++) {
    const u = seen[at * 2] as number;
    if (Number.isNaN(u)) continue;
    const column = Math.floor((at % wide) / SAMPLES);
    const row = Math.floor(at / wide / SAMPLES);
    addTexel(cells, (row * across + column) * CHANNELS, mip, u, seen[at * 2 + 1] as number);
  }
  return cells;
}

const mipFor = ({ mips, texelsPerElmo }: Paint, samplesPerElmo: number) => {
  const halved = Math.max(0, Math.round(Math.log2(texelsPerElmo / samplesPerElmo)));
  return mips[Math.min(halved, mips.length - 1)] as Paint["mips"][number];
};

const repeated = (value: number, size: number) =>
  Math.min(size - 1, Math.floor((value - Math.floor(value)) * size));

function addTexel(
  cells: Float32Array,
  at: number,
  { width, height, data }: Paint["mips"][number],
  u: number,
  v: number,
): void {
  // The first row is at v = 1: the renderers draw 1 - v (model.vert, model.wgsl).
  const texel = (repeated(1 - v, height) * width + repeated(u, width)) * 4;
  const share = 1 / (SAMPLES * SAMPLES);
  const team = (data[texel + 3] as number) / 255;
  for (let k = 0; k < 3; k++)
    cells[at + k] = (cells[at + k] as number) + (data[texel + k] as number) * (1 - team) * share;
  cells[at + 3] = (cells[at + 3] as number) + team * share;
  cells[at + 4] = (cells[at + 4] as number) + share;
}

// Per sample the texture coordinates of the front face nearest to the eye (NaN: nothing there).
function nearest(mesh: Posed, view: View, step: number, wide: number): Float32Array {
  const flat = flattened(mesh, view, step);
  const depth = new Float32Array(wide * wide).fill(Number.NEGATIVE_INFINITY);
  const seen = new Float32Array(wide * wide * 2).fill(Number.NaN);
  const { indices } = mesh;
  for (let t = 0; t < indices.length; t += 3)
    fill(flat, [indices[t], indices[t + 1], indices[t + 2]] as Corners, wide, depth, seen);
  return seen;
}

type Corners = [number, number, number];

// Per vertex: x, y in samples, how near it is, u, v.
function flattened({ points }: Posed, view: View, step: number): Float32Array {
  const flat = points.slice();
  for (let at = 0; at < points.length; at += 5) {
    const [x, y, z] = points.subarray(at, at + 3) as unknown as Point;
    flat[at] = (dot(view.right, x, y, z) - view.low[0]) / step;
    flat[at + 1] = (dot(view.up, x, y, z) - view.low[1]) / step;
    flat[at + 2] = dot(view.towards, x, y, z);
  }
  return flat;
}

function fill(
  flat: Float32Array,
  corners: Corners,
  wide: number,
  depth: Float32Array,
  seen: Float32Array,
): void {
  const [a, b, c] = corners.map((i) => flat.subarray(i * 5, i * 5 + 5)) as [
    Float32Array,
    Float32Array,
    Float32Array,
  ];
  const [ax, ay, bx, by, cx, cy] = [a[0], a[1], b[0], b[1], c[0], c[1]] as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (area <= 0) return; // seen from behind
  const from = (low: number) => Math.max(0, Math.ceil(low - 0.5));
  const to = (high: number) => Math.min(wide - 1, Math.floor(high - 0.5));
  const last = to(Math.max(ax, bx, cx));
  for (let y = from(Math.min(ay, by, cy)); y <= to(Math.max(ay, by, cy)); y++)
    for (let x = from(Math.min(ax, bx, cx)); x <= last; x++) {
      const [px, py] = [x + 0.5 - ax, y + 0.5 - ay];
      const second = (px * (cy - ay) - (cx - ax) * py) / area;
      const third = ((bx - ax) * py - px * (by - ay)) / area;
      if (second < 0 || third < 0 || second + third > 1) continue;
      const mixed = (k: number) =>
        (a[k] as number) * (1 - second - third) +
        (b[k] as number) * second +
        (c[k] as number) * third;
      const at = y * wide + x;
      if (mixed(2) <= (depth[at] as number)) continue;
      depth[at] = mixed(2);
      seen[at * 2] = mixed(3);
      seen[at * 2 + 1] = mixed(4);
    }
}
