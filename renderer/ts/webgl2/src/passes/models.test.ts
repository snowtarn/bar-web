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
  const program = (kind: string) => ({
    program: kind,
    units: {},
    uniforms: new Map(),
    turn: "had",
  });
  const kinds = Object.keys(MODEL_PROGRAMS);
  const programs = Object.fromEntries(kinds.map((kind) => [kind, program(kind)]));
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

test("whole models without holes have a program of their own, partly shown ones have not", () => {
  const { models, calls } = withLevel();
  const ranges = Uint32Array.of(DEF, 0, 1, DEF, 1, 1);
  models.draw("units", INPUTS, { ranges, rangeCount: 2, partly: Uint8Array.of(1, 0) });
  assert.deepEqual(argsOf(calls, "useProgram"), [["units"], ["wholeUnits"]]);
});

test("a texture with holes keeps its models from the program for whole ones", () => {
  const { models, calls } = withLevel();
  const seeThrough = {
    width: 1,
    height: 1,
    data: new Uint8Array(4),
    bytesPerRow: 4,
    rowsPerImage: 1,
  };
  models.setTexture("holed", { format: "rgba8unorm", levels: [seeThrough] });
  models.setLevel(DEF, 1, triangles(1), models.material(null, "holed"));
  const at = { ranges: Uint32Array.of(DEF, 0, 1), rangeCount: 1, levels: Uint8Array.of(1) };
  models.draw("units", INPUTS, { ...at, partly: Uint8Array.of(0) });
  assert.deepEqual(argsOf(calls, "useProgram"), [["units"]]);
});

test("the depth of whole units is drawn first, then of the picture only what is in front", () => {
  const { models, calls } = withLevel();
  const ranges = Uint32Array.of(DEF, 0, 1, DEF, 1, 1);
  const units = { ranges, rangeCount: 2, partly: Uint8Array.of(0, 1) };
  models.drawDepths(INPUTS, units);
  assert.deepEqual(argsOf(calls, "useProgram"), [["wholeUnitDepths"]]);
  assert.equal(argsOf(calls, "drawElementsInstanced").length, 1);
  calls.length = 0;
  models.draw("units", INPUTS, units);
  assert.deepEqual(argsOf(calls, "useProgram"), [["wholeUnits"], ["units"]]);
  assert.deepEqual(argsOf(calls, "depthMask").slice(-2), [[false], [true]]);
});

test("units whose depth was not drawn, such as rockets' bodies, write it themselves", () => {
  const { models, calls } = withLevel();
  const whole = () => ({
    ranges: Uint32Array.of(DEF, 0, 1),
    rangeCount: 1,
    partly: Uint8Array.of(0),
  });
  models.drawDepths(INPUTS, whole());
  models.draw("units", INPUTS, whole());
  assert.deepEqual(argsOf(calls, "depthMask").at(-1), [true]);
});

test("a frame without the depths draws all units as if there never were any", () => {
  const { models, calls } = withLevel();
  const units = { ranges: Uint32Array.of(DEF, 0, 1), rangeCount: 1, partly: Uint8Array.of(0) };
  models.drawDepths(INPUTS, units);
  models.drawDepths(INPUTS, null);
  models.draw("units", INPUTS, units);
  assert.deepEqual(argsOf(calls, "depthMask").at(-1), [true]);
});
