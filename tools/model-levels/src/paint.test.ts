import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVEL_VERTEX_WORDS, type LevelMesh } from "../../../renderer/ts/assets/src/level-file.ts";
import { type Paint, paintCheck, withinLimits } from "./paint.ts";

const SIDE = 20;

// A square on the ground whose texture is moved by `shift` of its width.
function square(shift: number): LevelMesh {
  const corners = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ] as const;
  const words = corners.flatMap(([x, z]) => [x * SIDE, 0, z * SIDE, 0, 1, 0, x + shift, z, 0]);
  assert.equal(words.length, corners.length * LEVEL_VERTEX_WORDS);
  return { vertices: Float32Array.from(words), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };
}

// The square with one place of the texture's height all over.
function allAt(v: number): LevelMesh {
  const { vertices, indices } = square(0);
  for (let i = 7; i < vertices.length; i += LEVEL_VERTEX_WORDS) vertices[i] = v;
  return { vertices, indices };
}

// Left half grey, right half the team's colour.
const HALVES: Paint = {
  texelsPerElmo: 2 / SIDE,
  mips: [{ width: 2, height: 1, data: Uint8Array.of(120, 120, 120, 0, 120, 120, 120, 255) }],
};

const check = paintCheck(square(0), [[0, 0, 0]], HALVES);

test("the same paint in the same place does not differ", () => {
  assert.deepEqual(check({ ...square(0), error: 1 }), { team: 0, colour: 0, spots: 0 });
});

test("paint in another place is seen though there is as much of it", () => {
  const moved = check({ ...square(0.5), error: 1 });
  assert.ok(moved.team < 0.05);
  assert.ok(moved.spots > 0.9);
  assert.equal(withinLimits(moved), false);
});

test("a texture's first row is at v = 1, as the renderers draw it", () => {
  const paint: Paint = {
    texelsPerElmo: 2 / SIDE,
    mips: [{ width: 1, height: 2, data: Uint8Array.of(120, 120, 120, 0, 120, 120, 120, 255) }],
  };
  const teams = paintCheck(allAt(0.25), [[0, 0, 0]], paint);
  assert.equal(teams({ ...allAt(0.75), error: 1 }).team, 1); // all of it gone, none too much
});

test("the team's colour gone is all of it", () => {
  const { vertices, indices } = square(0);
  for (let i = 6; i < vertices.length; i += LEVEL_VERTEX_WORDS) vertices[i] = 0.25; // all grey
  assert.equal(check({ vertices, indices, error: 1 }).team, 1);
});

test("a model can be held to a part of the limits", () => {
  const seen = { team: 0.15, colour: 0, spots: 0 };
  assert.equal(withinLimits(seen), true);
  assert.equal(withinLimits(seen, 0.5), false);
});
