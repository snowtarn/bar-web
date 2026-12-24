import assert from "node:assert/strict";
import { test } from "node:test";
import { AssetError } from "./errors.ts";
import { LEVEL_VERTEX_WORDS, type LevelMesh, readLevel, writeLevel } from "./level-file.ts";

type Vertex = [position: number[], normal: number[], uv: [number, number], piece: number];

function mesh(vertices: Vertex[], indices: number[]): LevelMesh {
  const words = new Float32Array(vertices.length * LEVEL_VERTEX_WORDS);
  const pieces = new Uint32Array(words.buffer);
  vertices.forEach(([position, normal, uv, piece], i) => {
    words.set([...position, ...normal, ...uv], i * LEVEL_VERTEX_WORDS);
    pieces[i * LEVEL_VERTEX_WORDS + 8] = piece;
  });
  return { vertices: words, indices: Uint16Array.from(indices) };
}

const DIAGONAL = Math.SQRT1_2;
const SHADE = 0.4; // in the fraction of u * 16384
const QUAD = mesh(
  [
    [[-10, 0, 2], [0, 1, 0], [(5000 + SHADE) / 16384, 0.25], 0],
    [[10, 0, 2], [0, 0, -1], [0.5, 1], 1],
    [[10, 7.5, -3], [DIAGONAL, 0, -DIAGONAL], [0, 0], 1],
    [[-10, 7.5, 0.1], [-1, 0, 0], [0.999, 0.75], 17],
  ],
  [0, 1, 2, 0, 2, 3],
);

function assertNear(actual: ArrayLike<number>, expected: ArrayLike<number>, by: number): void {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++)
    assert.ok(Math.abs((actual[i] as number) - (expected[i] as number)) <= by, `value ${i}`);
}

const vertexOf = (m: LevelMesh, i: number) =>
  m.vertices.subarray(i * LEVEL_VERTEX_WORDS, (i + 1) * LEVEL_VERTEX_WORDS);

test("a level read back is the one written, but for the rounding", () => {
  const back = readLevel(writeLevel(QUAD));
  assert.deepEqual(back.indices, QUAD.indices);
  for (let i = 0; i < 4; i++) {
    const [now, was] = [vertexOf(back, i), vertexOf(QUAD, i)];
    assertNear(now.subarray(0, 3), was.subarray(0, 3), 0.001);
    assertNear(now.subarray(3, 6), was.subarray(3, 6), 0.02);
    assertNear(now.subarray(6, 8), was.subarray(6, 8), 1 / 16384);
  }
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => new Uint32Array(vertexOf(back, i).slice().buffer)[8]),
    [0, 1, 1, 17],
  );
});

test("the shade in the fraction of u is kept", () => {
  const u = vertexOf(readLevel(writeLevel(QUAD)), 0)[6] as number;
  assert.equal(Math.floor(u * 16384), 5000);
  assertNear([(u * 16384) % 1], [SHADE], 0.01);
});

test("a level that is cut, corrupt or something else is an error", () => {
  const file = writeLevel(QUAD);
  const wrongIndex = file.slice();
  wrongIndex[wrongIndex.length - 1] = 1;
  for (const bytes of [new Uint8Array(3), new Uint8Array(64), file.subarray(0, -1), wrongIndex])
    assert.throws(() => readLevel(bytes), AssetError);
});

test("vertices have to be in the order of their use", () => {
  assert.throws(() => writeLevel({ ...QUAD, indices: Uint16Array.of(2, 1, 0) }), AssetError);
});
