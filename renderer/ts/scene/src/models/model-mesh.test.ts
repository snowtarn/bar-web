import assert from "node:assert/strict";
import { test } from "node:test";
import { allocatedBy } from "../testing/alloc-meter.ts";
import {
  bakeMesh,
  MESH_VERTEX_FLOATS,
  type ModelSource,
  meshBytes,
  piecePlaces,
  SOURCE_VERTEX_FLOATS,
} from "./model-mesh.ts";

type Offset = [number, number, number];

// A model whose pieces each hold one triangle at their own origin.
function model(pieces: { name?: string; parent: number; offset: Offset }[]): ModelSource {
  const vertices = new Float32Array(pieces.length * 3 * SOURCE_VERTEX_FLOATS);
  const indices: number[] = [];
  pieces.forEach((_, p) => {
    const corners: Offset[] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
    ];
    corners.forEach((corner, c) => {
      const v = p * 3 + c;
      vertices.set([...corner, 0, 1, 0, 0.25, 0.75], v * SOURCE_VERTEX_FLOATS);
      indices.push(v);
    });
  });
  return {
    pieces: pieces.map((piece, p) => ({ ...piece, firstVertex: p * 3, vertexCount: 3 })),
    vertices,
    indices: Uint32Array.from(indices),
  };
}

function position(mesh: { vertices: Float32Array }, v: number): number[] {
  return [...mesh.vertices.subarray(v * MESH_VERTEX_FLOATS, v * MESH_VERTEX_FLOATS + 3)];
}

const ROOT_AND_CHILD = model([
  { parent: -1, offset: [10, 0, 0] },
  { parent: 0, offset: [0, 5, 0] },
]);

test("a piece's place is its offset plus its parent's place", () => {
  const places = piecePlaces(ROOT_AND_CHILD.pieces);
  assert.deepEqual(places, [
    [10, 0, 0],
    [10, 5, 0],
  ]);
});

function pieceOf(mesh: { vertices: Float32Array }, v: number): number {
  return new Uint32Array(mesh.vertices.buffer)[v * MESH_VERTEX_FLOATS + 8] as number;
}

test("baking keeps each vertex in its piece's space, with the piece's index", () => {
  const mesh = bakeMesh(ROOT_AND_CHILD);
  assert.deepEqual(position(mesh, 4), [1, 0, 0]);
  assert.deepEqual(
    [pieceOf(mesh, 0), pieceOf(mesh, 2), pieceOf(mesh, 3), pieceOf(mesh, 5)],
    [0, 0, 1, 1],
  );
});

test("baking keeps normals and texture coordinates", () => {
  const mesh = bakeMesh(ROOT_AND_CHILD);
  assert.deepEqual([...mesh.vertices.subarray(3, 8)], [0, 1, 0, 0.25, 0.75]);
});

test("baking gives each piece's parent and its offset: the rest pose", () => {
  const mesh = bakeMesh(ROOT_AND_CHILD);
  assert.deepEqual([...mesh.parents], [-1, 0]);
  assert.deepEqual([...mesh.offsets], [10, 0, 0, 0, 5, 0]);
});

test("indices are 16-bit when they fit", () => {
  const mesh = bakeMesh(ROOT_AND_CHILD);
  assert.ok(mesh.indices instanceof Uint16Array);
  assert.deepEqual([...mesh.indices], [0, 1, 2, 3, 4, 5]);
});

test("indices stay 32-bit for more than 65,536 vertices", () => {
  const big = { ...ROOT_AND_CHILD, vertices: new Float32Array(70000 * SOURCE_VERTEX_FLOATS) };
  assert.ok(bakeMesh(big).indices instanceof Uint32Array);
});

test("the bounds enclose the vertices in the rest pose", () => {
  const { bounds } = bakeMesh(ROOT_AND_CHILD);
  assert.deepEqual(
    [bounds.min, bounds.max],
    [
      [10, 0, 0],
      [11, 6, 0],
    ],
  );
  assert.deepEqual(bounds.centre, [10.5, 3, 0]);
  assert.equal(bounds.radius, Math.hypot(0.5, 3));
});

test("a model without triangles has a point for bounds", () => {
  const empty = { pieces: [], vertices: new Float32Array(0), indices: new Uint32Array(0) };
  assert.deepEqual(bakeMesh(empty).bounds.radius, 0);
});

test("a piece listed before its parent is refused", () => {
  const broken = model([{ parent: 1, offset: [0, 0, 0] }]);
  assert.throws(() => bakeMesh(broken));
});

test("the pieces keep their names, empty where none is given", () => {
  const named = model([
    { name: "base", parent: -1, offset: [0, 0, 0] },
    { parent: 0, offset: [0, 0, 0] },
  ]);
  assert.deepEqual(bakeMesh(named).pieceNames, ["base", ""]);
});

test("meshBytes counts both buffers", () => {
  assert.equal(meshBytes(bakeMesh(ROOT_AND_CHILD)), 6 * 36 + 6 * 2);
});

test("baking a model makes no object per vertex or index", () => {
  const triangles = 5000;
  const source: ModelSource = {
    pieces: [{ parent: -1, offset: [0, 0, 0], firstVertex: 0, vertexCount: triangles * 3 }],
    vertices: new Float32Array(triangles * 3 * SOURCE_VERTEX_FLOATS),
    indices: Uint32Array.from({ length: triangles * 3 }, (_, i) => i),
  };
  for (let i = 0; i < 30; i++) bakeMesh(source); // until the loops are optimised
  // the arrays' own memory is outside the heap; a view per vertex and an iterator result per index are not
  const bytes = allocatedBy(() => bakeMesh(source));
  assert.ok(bytes < 1.5e6, `${bytes} bytes allocated`);
});
