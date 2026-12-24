// The levels of detail of a model: its triangles merged as far as each error allows, piece by piece
// (pieces move against each other), into meshes of their own.
import { MeshoptEncoder } from "meshoptimizer/encoder";
import { type Flags, MeshoptSimplifier } from "meshoptimizer/simplifier";
import type { LevelMesh } from "../../../renderer/ts/assets/src/level-file.ts";
import { LEVEL_VERTEX_WORDS } from "../../../renderer/ts/assets/src/level-file.ts";
import { splitByMark } from "./parts.ts";
import { elmosPerUv } from "./surface.ts";

export interface MadeLevel extends LevelMesh {
  /** How far it is off the full model at most, elmos. */
  error: number;
}

/**
 * The errors tried, elmos: each level has about 0.6 of the triangles of the one before. The first is
 * under a pixel up to 10 pixels per elmo, about as near as one looks, so the full model is none.
 */
export const LEVEL_ERRORS = [0.1, 0.2, 0.4, 0.75, 1.5, 3] as const;
/** A level has at most this part of the triangles of the one before, or it is left out. */
const WORTH_IT = 0.7;
// What a wrong normal counts for, in elmos the surface is off, by its difference. On the fine levels
// a flat plate must not be shaded as if it were round, on a coarse one it is a few pixels.
const normalWeight = (error: number) => Math.min(4, Math.max(1, 0.8 / error));

/** How careful merging is with the paint. */
interface Care {
  /** What an elmo the texture is moved by on the surface counts for, in elmos the surface is off. */
  texture: number;
  /** Hard edges and texture seams may merge too, at the price of wrong normals and paint. */
  acrossEdges: boolean;
}

// From the fewest triangles to the truest paint.
const CARES: readonly Care[] = [
  { texture: 0.3, acrossEdges: true },
  { texture: 1, acrossEdges: true },
  { texture: 3, acrossEdges: true },
  { texture: 1, acrossEdges: false },
];

/** How far of the error merging may go: less far also when no care is enough for the paint. */
const PARTS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.35, 0.25] as const;
/** A level may start with this many times the triangles it is to have: going piece by piece saves some. */
const ROOM = 1.4;
/** A piece is tried again only with at most this part of its triangles. */
const FEWER = 0.95;

/** Whether a level looks like the full model at the distance its error is for (paint.ts). */
export type LooksRight = (level: MadeLevel) => boolean;

export const ready = Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

/** A piece and its vertices that stay in every level. */
interface HeldPiece {
  piece: Piece;
  held: Uint8Array;
}

/** What is left of each piece, by the mesh's vertices. */
type Merged = readonly Uint32Array[];

/**
 * The levels of `mesh`, finest first. The vertices `kept` (points.ts) are in each of them. An
 * error whose level cannot be made to look right has none.
 */
export function makeLevels(
  mesh: LevelMesh,
  errors: readonly number[] = LEVEL_ERRORS,
  kept: ReadonlySet<number> = new Set(),
  looksRight: LooksRight = () => true,
): MadeLevel[] {
  const pieces = piecesOf(mesh).map((piece) => ({ piece, held: heldOf(piece, kept) }));
  const levels: MadeLevel[] = [];
  for (const error of errors) {
    const levelOf = (merged: Merged) => ({
      ...inOrderOfUse(mesh.vertices, joined(merged)),
      error,
    });
    const most = (levels.at(-1)?.indices.length ?? Number.POSITIVE_INFINITY) * WORTH_IT;
    const least = fewestRight(waysToMerge(pieces, error), most, (way) => looksRight(levelOf(way)));
    if (least) levels.push(levelOf(least));
  }
  return levels;
}

// The pieces merged in every way, the one with the fewest triangles first.
function waysToMerge(pieces: readonly HeldPiece[], error: number): Merged[] {
  const ways = PARTS.flatMap((part) =>
    CARES.map((care) =>
      pieces.map(({ piece, held }) => simplified(piece, held, error * part, care)),
    ),
  );
  return ways.filter((way) => size(way) > 0).sort((a, b) => size(a) - size(b));
}

const size = (merged: Merged) => merged.reduce((sum, piece) => sum + piece.length, 0);

// The fewest triangles found that look right, if they have at most `most` indices.
function fewestRight(
  ways: readonly Merged[],
  most: number,
  right: (way: Merged) => boolean,
): Merged | null {
  const even = ways.find((way) => size(way) <= most * ROOM && right(way));
  if (!even) return null;
  const least = pieceByPiece(even, ways, right);
  return size(least) <= most ? least : null;
}

// `start` with each piece, the largest first, merged as far as the whole still looks right: the
// paint of most pieces allows more than that of the one that shows it first.
function pieceByPiece(
  start: Merged,
  ways: readonly Merged[],
  right: (way: Merged) => boolean,
): Merged {
  const largestFirst = [...start.keys()].sort((a, b) => sizeAt(start, b) - sizeAt(start, a));
  return largestFirst.reduce((best, i) => {
    const others = fewerOf(ways, i, sizeAt(best, i) * FEWER).map((piece) => best.with(i, piece));
    return others.find(right) ?? best;
  }, start);
}

const sizeAt = (merged: Merged, i: number) => (merged[i] as Uint32Array).length;

// What the ways leave of piece `i`, each size below `limit` once, the smallest first.
function fewerOf(ways: readonly Merged[], i: number, limit: number): Uint32Array[] {
  const bySize = new Map(ways.map((way) => [sizeAt(way, i), way[i] as Uint32Array]));
  return [...bySize.values()]
    .filter(({ length }) => length < limit)
    .sort((a, b) => a.length - b.length);
}

/** The part of a mesh that is one piece: its triangles by its own vertices. */
export interface Piece {
  /** The mesh's vertex each of its vertices is. */
  source: Uint32Array;
  indices: Uint32Array;
  positions: Float32Array;
  /** Normal and texture coordinates, five values a vertex. */
  attributes: Float32Array;
}

export function piecesOf({ vertices, indices }: LevelMesh): Piece[] {
  const pieceAt = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const byPiece = new Map<number, number[]>();
  for (let i = 0; i < indices.length; i++) {
    const vertex = indices[i] as number;
    const piece = pieceAt[vertex * LEVEL_VERTEX_WORDS + 8] as number;
    const list = byPiece.get(piece) ?? [];
    byPiece.set(piece, list);
    list.push(vertex);
  }
  return [...byPiece.values()].map((list) => pieceOf(vertices, list));
}

/** The triangles `used` as a mesh of their own vertices. */
export function pieceOf(vertices: Float32Array, used: ArrayLike<number>): Piece {
  const own = new Map<number, number>();
  const indices = Uint32Array.from(used, (vertex: number) => {
    const known = own.get(vertex) ?? own.size;
    own.set(vertex, known);
    return known;
  });
  const source = Uint32Array.from(own.keys());
  return {
    source,
    indices,
    positions: columns(vertices, source, 0, 3),
    attributes: columns(vertices, source, 3, 5),
  };
}

// Words [first, first + count) of these vertices.
function columns(
  vertices: Float32Array,
  of: Uint32Array,
  first: number,
  count: number,
): Float32Array {
  const out = new Float32Array(of.length * count);
  of.forEach((vertex, i) => {
    const at = vertex * LEVEL_VERTEX_WORDS + first;
    out.set(vertices.subarray(at, at + count), i * count);
  });
  return out;
}

// The triangles left of a piece, by the mesh's vertices. Small parts go once they are smaller than the error, but not the ones that make the piece as large as it is.
function simplified(piece: Piece, held: Uint8Array, error: number, care: Care): Uint32Array {
  const { source, indices, positions } = piece;
  if (error === 0) return indices.map((i) => source[i] as number);
  const { marked, rest } = splitByMark(indices, positions, held);
  const left = joined([
    mergedToHeld(piece, marked, held, error, care),
    merged(piece, rest, held, error, care, ["Prune"]),
  ]);
  return left.map((i) => source[i] as number);
}

// The parts with the held vertices. Merging across edges can fold all triangles at one away: then
// with less error, and at last without merging across edges.
function mergedToHeld(
  piece: Piece,
  indices: Uint32Array,
  held: Uint8Array,
  error: number,
  care: Care,
): Uint32Array {
  for (const part of [1, 0.5, 0.25]) {
    const left = merged(piece, indices, held, error * part, care);
    const used = new Set(left);
    if (held.every((mark, vertex) => mark === 0 || used.has(vertex))) return left;
  }
  return merged(piece, indices, held, error, { ...care, acrossEdges: false });
}

function merged(
  piece: Piece,
  indices: Uint32Array,
  held: Uint8Array,
  error: number,
  care: Care,
  flags: Flags[] = [],
): Uint32Array {
  if (indices.length === 0) return indices;
  const scale = MeshoptSimplifier.getScale(piece.positions, 3); // what its errors are relative to
  const normal = normalWeight(error) / scale;
  const texture = (care.texture * elmosPerUv(piece)) / scale;
  const [left] = MeshoptSimplifier.simplifyWithAttributes(
    indices,
    piece.positions,
    3,
    piece.attributes,
    5,
    [normal, normal, normal, texture, texture],
    held,
    0,
    error / scale,
    care.acrossEdges ? [...flags, "Permissive"] : flags,
  );
  return left;
}

// The vertices of a piece that stay in every level.
function heldOf({ positions, source }: Piece, kept: ReadonlySet<number>): Uint8Array {
  const outer = outermost(positions);
  return outer.map((mark, i) => mark | Number(kept.has(source[i] as number)));
}

/**
 * Marks a vertex on each of the six sides of the box around these positions. They stay in every
 * level: no piece vanishes, and a barrel reaches as far as the point its shots leave from.
 */
export function outermost(positions: Float32Array): Uint8Array {
  const marks = new Uint8Array(positions.length / 3);
  for (let axis = 0; axis < 3; axis++)
    for (const side of [-1, 1]) marks[farthest(positions, axis, side)] = 1;
  return marks;
}

function farthest(positions: Float32Array, axis: number, side: number): number {
  let best = 0;
  for (let i = 1; i < positions.length / 3; i++)
    if (side * (positions[i * 3 + axis] as number) > side * (positions[best * 3 + axis] as number))
      best = i;
  return best;
}

function joined(parts: readonly Uint32Array[]): Uint32Array {
  const all = new Uint32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

// The triangles in an order the GPU draws fast and that compresses well, and only the vertices they use, in the order of use.
function inOrderOfUse(vertices: Float32Array, indices: Uint32Array): LevelMesh {
  const [places, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const out = new Float32Array(count * LEVEL_VERTEX_WORDS);
  places.forEach((to, from) => {
    if (to === 0xffffffff) return; // not used
    const at = from * LEVEL_VERTEX_WORDS;
    out.set(vertices.subarray(at, at + LEVEL_VERTEX_WORDS), to * LEVEL_VERTEX_WORDS);
  });
  return { vertices: out, indices };
}
