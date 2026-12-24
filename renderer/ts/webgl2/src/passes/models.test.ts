import assert from "node:assert/strict";
import { test } from "node:test";
import { argsOf, fakeGl } from "../testing/fake-gl.ts";
import { MODEL_PROGRAMS, type ModelInputs, ModelsGl } from "./models.ts";

const DEF = 3;
const triangles = (count: number) => ({
  vertices: new Float32Array(9),
  indices: new Uint16Array(count * 3),
});
const unbound = { bind: () => {} };
const INPUTS = { lightMap: unbound, hills: unbound } as unknown as ModelInputs;

// Definition DEF with a model of 100 triangles and a level 2 of 10.
function withLevel() {
  const { gl, calls } = fakeGl();
  const program = { program: {}, units: {}, uniforms: new Map(), turn: "had" };
  const programs = Object.fromEntries(Object.keys(MODEL_PROGRAMS).map((kind) => [kind, program]));
  const caps = { s3tc: false, astc: false, etc2: false, anisotropy: 1 };
  const models = new ModelsGl(gl, caps, programs as never);
  models.setModel(DEF, triangles(100) as never, models.material(null, null));
  models.setLevel(DEF, 2, triangles(10), models.material("own", null));
  return { models, calls };
}

// The triangles of each draw of one unit of DEF at each of these levels.
function drawnAt({ models, calls }: ReturnType<typeof withLevel>, levels: number[]) {
  const before = argsOf(calls, "drawElementsInstanced").length;
  const ranges = Uint32Array.from(levels.flatMap((_, i) => [DEF, i, 1]));
  models.draw("units", INPUTS, {
    ranges,
    rangeCount: levels.length,
    levels: Uint8Array.from(levels),
  });
  return argsOf(calls, "drawElementsInstanced")
    .slice(before)
    .map(([, indices]) => (indices as number) / 3);
}

test("a unit is drawn at its range's level of detail, or as its own model", () => {
  assert.deepEqual(drawnAt(withLevel(), [0, 2]), [100, 10]);
});

test("a dropped level gives its memory back and is drawn no more", () => {
  const world = withLevel();
  const { modelBytes } = world.models.stats;
  world.models.dropLevel(DEF, 2);
  assert.equal(modelBytes - world.models.stats.modelBytes, 9 * 4 + 30 * 2);
  assert.equal(argsOf(world.calls, "deleteBuffer").length, 2);
  assert.deepEqual(drawnAt(world, [0, 2]), [100]);
});
