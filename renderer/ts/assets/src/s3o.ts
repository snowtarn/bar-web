import { ByteReader } from "./byte-reader.ts";
import { AssetError } from "./errors.ts";

/** Layout as in Recoil's `rts/Rendering/Models/s3o.h`. */
const MAGIC = "Spring unit\0";
const HEADER_SIZE = 52;
const PIECE_SIZE = 52;
const VERTEX_SIZE = 32;
const STRIP_RESTART = 0xffffffff;
// Pieces may share data, so file size alone does not bound the output; these caps do.
const MAX_VERTICES = 1 << 22;
const MAX_INDICES = 1 << 24;

/** Floats per vertex in `S3oModel.vertices`: position, normal, texture coordinates. */
export const S3O_VERTEX_STRIDE = 8;

type S3oPrimitive = "triangles" | "triangle-strip" | "quads";
const PRIMITIVES: readonly S3oPrimitive[] = ["triangles", "triangle-strip", "quads"];

interface S3oPiece {
  name: string;
  /** Index into `S3oModel.pieces`, or -1 for the root. */
  parent: number;
  /** Indices into `S3oModel.pieces`. */
  children: number[];
  /** Offset from the parent piece. */
  offset: [number, number, number];
  /** The primitive type stored in the file; `indices` are always triangles. */
  primitiveType: S3oPrimitive;
  /** This piece's vertices are `vertices[firstVertex * 8 ...]`, `vertexCount` of them. */
  firstVertex: number;
  vertexCount: number;
  /** This piece's triangle list is `indices[firstIndex ...]`, `indexCount` entries. */
  firstIndex: number;
  indexCount: number;
}

export interface S3oModel {
  radius: number;
  height: number;
  /** Middle of the collision sphere, relative to the model origin. */
  mid: [number, number, number];
  /** Texture file names (as stored, e.g. "arm_color.dds"); empty when absent. */
  textures: [string, string];
  /** Pieces in depth-first order, root first. */
  pieces: S3oPiece[];
  /** Interleaved vertices of all pieces: x y z nx ny nz u v (piece-local space). */
  vertices: Float32Array;
  /** Triangle list over all pieces; values index `vertices` (already offset per piece). */
  indices: Uint32Array;
}

interface RawPiece {
  name: string;
  offset: [number, number, number];
  primitive: S3oPrimitive;
  numVertices: number;
  vertices: number;
  vertexTableSize: number;
  vertexTable: number;
  children: number[];
}

/** Parse an S3O model. Throws `AssetError` on truncated or malformed data. */
export function readS3o(bytes: Uint8Array): S3oModel {
  const reader = new ByteReader(bytes, "S3O");
  if (reader.length < HEADER_SIZE || latin1(reader.slice(0, 12, "magic")) !== MAGIC) {
    throw new AssetError("S3O: not an S3O file (bad magic or too short)");
  }
  const rootOffset = reader.i32(36, "root piece");
  const raws = collectPieces(reader, rootOffset);
  return assemble(reader, raws.pieces, raws.parents, {
    radius: reader.f32(16, "radius"),
    height: reader.f32(20, "height"),
    mid: [reader.f32(24, "mid x"), reader.f32(28, "mid y"), reader.f32(32, "mid z")],
    textures: [
      optionalString(reader, reader.i32(44, "texture 1"), "texture 1"),
      optionalString(reader, reader.i32(48, "texture 2"), "texture 2"),
    ],
  });
}

function latin1(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}

function optionalString(reader: ByteReader, offset: number, field: string): string {
  return offset === 0 ? "" : reader.cstring(offset, field).text;
}

/** Walk the tree from the root, depth first; a piece reached twice is an error. */
function collectPieces(
  reader: ByteReader,
  rootOffset: number,
): { pieces: RawPiece[]; parents: number[] } {
  const pieces: RawPiece[] = [];
  const parents: number[] = [];
  const seen = new Set<number>();
  const pending: { offset: number; parent: number }[] = [{ offset: rootOffset, parent: -1 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next.offset)) {
      throw new AssetError(`S3O: piece at ${next.offset} is reached twice`);
    }
    seen.add(next.offset);
    const index = pieces.length;
    const piece = readPiece(reader, next.offset);
    pieces.push(piece);
    parents.push(next.parent);
    for (let i = piece.children.length - 1; i >= 0; i--) {
      pending.push({ offset: piece.children[i] as number, parent: index });
    }
  }
  return { pieces, parents };
}

function readPiece(reader: ByteReader, at: number): RawPiece {
  reader.check(at, PIECE_SIZE, "piece");
  const numChildren = count(reader.i32(at + 4, "child count"), "child count");
  const childTable = reader.i32(at + 8, "child table");
  const primitiveCode = reader.i32(at + 24, "primitive type");
  const primitive = PRIMITIVES[primitiveCode];
  if (primitive === undefined) {
    throw new AssetError(`S3O: unknown primitive type ${primitiveCode} in piece at ${at}`);
  }
  const numVertices = count(reader.i32(at + 12, "vertex count"), "vertex count");
  const vertices = reader.i32(at + 16, "vertex offset");
  const vertexTableSize = count(reader.i32(at + 28, "index count"), "index count");
  const vertexTable = reader.i32(at + 32, "index offset");
  // Some tools write offsets that point nowhere for empty lists; the engine ignores those.
  if (numVertices > 0) {
    reader.check(vertices, numVertices * VERTEX_SIZE, "vertices");
  }
  if (vertexTableSize > 0) {
    reader.check(vertexTable, vertexTableSize * 4, "index table");
  }
  reader.check(numChildren > 0 ? childTable : 0, numChildren * 4, "child table");
  const children: number[] = [];
  for (let i = 0; i < numChildren; i++) {
    children.push(reader.i32(childTable + 4 * i, "child offset"));
  }
  return {
    name: reader.cstring(reader.i32(at, "name"), "piece name").text,
    offset: [reader.f32(at + 40, "x"), reader.f32(at + 44, "y"), reader.f32(at + 48, "z")],
    primitive,
    numVertices,
    vertices,
    vertexTableSize,
    vertexTable,
    children,
  };
}

function count(value: number, field: string): number {
  if (value < 0) {
    throw new AssetError(`S3O: negative ${field} (${value})`);
  }
  return value;
}

interface ModelInfo {
  radius: number;
  height: number;
  mid: [number, number, number];
  textures: [string, string];
}

function assemble(
  reader: ByteReader,
  raws: RawPiece[],
  parents: number[],
  info: ModelInfo,
): S3oModel {
  const totalVertices = raws.reduce((sum, raw) => sum + raw.numVertices, 0);
  const totalIndices = raws.reduce((sum, raw) => sum + raw.vertexTableSize, 0);
  if (totalVertices > MAX_VERTICES || totalIndices > MAX_INDICES) {
    throw new AssetError(`S3O: ${totalVertices} vertices and ${totalIndices} indices is too many`);
  }
  const vertices = new Float32Array(totalVertices * S3O_VERTEX_STRIDE);
  const triangles: number[] = [];
  const pieces: S3oPiece[] = [];
  let firstVertex = 0;
  raws.forEach((raw, index) => {
    fillVertices(reader, raw, vertices, firstVertex);
    const firstIndex = triangles.length;
    for (const value of triangulate(raw.primitive, readIndices(reader, raw), raw.numVertices)) {
      triangles.push(firstVertex + value);
    }
    const parent = parents[index] as number;
    pieces.push({
      name: raw.name,
      parent,
      children: [],
      offset: raw.offset,
      primitiveType: raw.primitive,
      firstVertex,
      vertexCount: raw.numVertices,
      firstIndex,
      indexCount: triangles.length - firstIndex,
    });
    pieces[parent]?.children.push(index);
    firstVertex += raw.numVertices;
  });
  return { ...info, pieces, vertices, indices: Uint32Array.from(triangles) };
}

function fillVertices(reader: ByteReader, raw: RawPiece, out: Float32Array, first: number) {
  for (let v = 0; v < raw.numVertices; v++) {
    for (let k = 0; k < S3O_VERTEX_STRIDE; k++) {
      const value = reader.f32(raw.vertices + v * VERTEX_SIZE + 4 * k, "vertex");
      // Normals (fields 3 to 5) that are not finite become zero, as in the engine.
      const isNormal = k >= 3 && k < 6;
      out[(first + v) * S3O_VERTEX_STRIDE + k] = isNormal && !Number.isFinite(value) ? 0 : value;
    }
  }
}

function readIndices(reader: ByteReader, raw: RawPiece): Uint32Array {
  if (raw.vertexTableSize === 0) {
    return new Uint32Array(0);
  }
  const bytes = reader.copy(raw.vertexTable, raw.vertexTableSize * 4, "index table");
  return new Uint32Array(bytes.buffer);
}

/** Convert one piece's indices to a triangle list; checks every index against `numVertices`. */
function triangulate(primitive: S3oPrimitive, indices: Uint32Array, numVertices: number): number[] {
  const out: number[] = [];
  const check = (index: number) => {
    if (index >= numVertices) {
      throw new AssetError(`S3O: index ${index} is out of range (${numVertices} vertices)`);
    }
  };
  const add = (a: number, b: number, c: number) => {
    check(a);
    check(b);
    check(c);
    out.push(a, b, c);
  };
  if (primitive === "triangles") {
    forEachTriangle(indices, add);
  } else if (primitive === "quads") {
    forEachQuad(indices, add);
  } else {
    forEachStripTriangle(indices, add);
  }
  return out;
}

function forEachTriangle(indices: Uint32Array, add: (a: number, b: number, c: number) => void) {
  if (indices.length % 3 !== 0) {
    throw new AssetError(`S3O: ${indices.length} indices is not a multiple of 3`);
  }
  for (let i = 0; i < indices.length; i += 3) {
    add(indices[i] as number, indices[i + 1] as number, indices[i + 2] as number);
  }
}

function forEachQuad(indices: Uint32Array, add: (a: number, b: number, c: number) => void) {
  if (indices.length % 4 !== 0) {
    throw new AssetError(`S3O: ${indices.length} indices is not a multiple of 4`);
  }
  for (let i = 0; i < indices.length; i += 4) {
    const a = indices[i] as number;
    const c = indices[i + 2] as number;
    add(a, indices[i + 1] as number, c);
    add(a, c, indices[i + 3] as number);
  }
}

/** Strips as the engine draws them: windows of three, none across a restart marker. */
function forEachStripTriangle(
  indices: Uint32Array,
  add: (a: number, b: number, c: number) => void,
) {
  for (let i = 0; i + 2 < indices.length; i++) {
    const a = indices[i] as number;
    const b = indices[i + 1] as number;
    const c = indices[i + 2] as number;
    if (a !== STRIP_RESTART && b !== STRIP_RESTART && c !== STRIP_RESTART) {
      add(a, b, c);
    }
  }
}
