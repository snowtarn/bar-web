import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVEL_VERTEX_WORDS, type LevelMesh } from "../../../renderer/ts/assets/src/level-file.ts";
import { makeLevels, outermost, piecesOf, ready } from "./make-levels.ts";
import { elmosPerUv } from "./surface.ts";

const RADIUS = 10;
const STEPS = 32;

await ready;

// Domes of STEPS x STEPS squares, one per piece, all in the same place.
function domes(pieces: number): LevelMesh {
  const words: number[][] = [];
  const indices: number[] = [];
  for (let piece = 0; piece < pieces; piece++) addDome(words, indices, piece);
  const vertices = Float32Array.from(words.flat());
  const pieceAt = new Uint32Array(vertices.buffer);
  words.forEach((word, i) => {
    pieceAt[i * LEVEL_VERTEX_WORDS + 8] = word[8] as number;
  });
  return { vertices, indices: Uint32Array.from(indices) };
}

function addDome(words: number[][], indices: number[], piece: number): void {
  const first = words.length;
  for (let j = 0; j <= STEPS; j++)
    for (let i = 0; i <= STEPS; i++) {
      const [u, v] = [i / STEPS, j / STEPS];
      const [x, z] = [u - 0.5, v - 0.5];
      const y = Math.sqrt(1 - x * x - z * z);
      words.push([x * RADIUS, y * RADIUS, z * RADIUS, x, y, z, u, v, piece]);
    }
  for (let j = 0; j < STEPS; j++)
    for (let i = 0; i < STEPS; i++) {
      const a = first + j * (STEPS + 1) + i;
      indices.push(a, a + STEPS + 1, a + 1, a + 1, a + STEPS + 1, a + STEPS + 2);
    }
}

const trianglesOf = (level: LevelMesh) => level.indices.length / 3;

test("each level has fewer triangles than the one before, and only the vertices it uses", () => {
  const levels = makeLevels(domes(1), [0, 0.05, 0.5]);
  assert.equal(levels.length, 3);
  const [full, middle, coarse] = levels.map(trianglesOf) as [number, number, number];
  assert.equal(full, STEPS * STEPS * 2);
  assert.ok(middle < full / 2 && coarse < middle / 2, `${full}, ${middle}, ${coarse}`);
  for (const { vertices, indices } of levels)
    assert.equal(new Set(indices).size, vertices.length / LEVEL_VERTEX_WORDS);
});

test("a level that saves little is left out", () => {
  const levels = makeLevels(domes(1), [0, 0.05, 0.051]);
  assert.deepEqual(
    levels.map(({ error }) => error),
    [0, 0.05],
  );
});

test("the vertices of a coarse level are off the surface by its error at most", () => {
  const [level] = makeLevels(domes(1), [0.2]);
  const { vertices } = level as LevelMesh;
  for (let at = 0; at < vertices.length; at += LEVEL_VERTEX_WORDS)
    assert.ok(Math.abs(Math.hypot(...vertices.subarray(at, at + 3)) - RADIUS) < 0.2);
});

test("pieces are simplified apart, even in the same place", () => {
  const one = makeLevels(domes(1), [0.1]).map(trianglesOf);
  const both = makeLevels(domes(2), [0.1])[0] as LevelMesh;
  assert.equal(trianglesOf(both), 2 * (one[0] as number));
  assert.equal(piecesOf(both).length, 2);
});

test("a picture laid once over a surface covers its size", () => {
  const [piece] = piecesOf(domes(1));
  const scale = elmosPerUv(piece as never);
  assert.ok(scale > RADIUS && scale < RADIUS * 1.2, `${scale}`);
});

test("a coarse level reaches as far as the full model on every side", () => {
  const box = ({ vertices }: LevelMesh) =>
    [0, 1, 2].flatMap((axis) => {
      const values = vertices.filter((_, i) => i % LEVEL_VERTEX_WORDS === axis);
      return [Math.min(...values), Math.max(...values)];
    });
  const [coarse] = makeLevels(domes(1), [2 * RADIUS]);
  assert.deepEqual(box(coarse as LevelMesh), box(domes(1)));
});

test("one vertex on each side of the box is marked", () => {
  const cross = [0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
  assert.deepEqual([...outermost(Float32Array.from(cross))], [0, 1, 1, 1, 1, 1, 1]);
});

test("a vertex to keep is in every level", () => {
  const mesh = domes(1);
  const kept = 5 * (STEPS + 1) + 7; // somewhere on the dome
  const at = kept * LEVEL_VERTEX_WORDS;
  const place = (vertices: Float32Array, i: number) => vertices.subarray(i, i + 3).join();
  const has = ({ vertices }: LevelMesh) => {
    const all = vertices.filter((_, i) => i % LEVEL_VERTEX_WORDS === 0);
    return [...all.keys()].some(
      (i) => place(vertices, i * LEVEL_VERTEX_WORDS) === place(mesh.vertices, at),
    );
  };
  assert.equal(has(makeLevels(mesh, [2])[0] as LevelMesh), false);
  assert.equal(has(makeLevels(mesh, [2], new Set([kept]))[0] as LevelMesh), true);
});

test("a level that does not look right has more triangles", () => {
  const enough = 2 * trianglesOf(makeLevels(domes(1), [1])[0] as LevelMesh);
  const [level] = makeLevels(domes(1), [1], new Set(), (made) => trianglesOf(made) >= enough);
  assert.ok(trianglesOf(level as LevelMesh) >= enough);
  assert.equal(level?.error, 1); // it is still for the same distance
});

test("only the piece whose paint shows it is merged less", () => {
  const ofPiece = (mesh: LevelMesh, i: number) => (piecesOf(mesh)[i]?.indices.length ?? 0) / 3;
  const coarse = makeLevels(domes(2), [1])[0] as LevelMesh;
  const enough = 2 * ofPiece(coarse, 0);
  const right = (made: LevelMesh) => ofPiece(made, 0) >= enough;
  const level = makeLevels(domes(2), [1], new Set(), right)[0] as LevelMesh;
  assert.ok(right(level));
  assert.equal(ofPiece(level, 1), ofPiece(coarse, 1));
});

test("an error whose level never looks right has none", () => {
  const levels = makeLevels(domes(1), [0.1, 2], new Set(), ({ error }) => error < 1);
  assert.deepEqual(
    levels.map(({ error }) => error),
    [0.1],
  );
});
