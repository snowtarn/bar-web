import assert from "node:assert/strict";
import { test } from "node:test";
import { lookAt, mat4, multiply, perspective } from "../math/mat4.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { frameOf } from "../testing/frames.ts";
import { DefShapes, ICON_FLOATS } from "../units/unit-batches.ts";
import { UnitMirror } from "../units/unit-mirror.ts";
import { type MarkView, type UnitMark, UnitMarks } from "./unit-marks.ts";

const UNIT = 5;
const CELLS: Record<string, number> = {
  "luaui/images/repeat.png": 1,
  "icons/skull.png": 2,
  "digit 4": 14,
  "luaui/images/ranks/rank7.png": 20,
};

// Looking along -z from `distance` before the unit at the origin, 100 pixels an elmo at distance 1.
function view(distance: number): MarkView {
  const projection = perspective(mat4(), Math.PI / 2, 1, 1, 10000);
  const camera = lookAt(
    mat4(),
    Float32Array.of(0, 0, distance),
    Float32Array.of(0, 0, 0),
    Float32Array.of(0, 1, 0),
  );
  return {
    viewProjection: multiply(mat4(), projection, camera),
    pixelsPerUnit: 100,
    pixelRatio: 1,
  };
}

// The marks drawn, each as [x, y, size in pixels, cell].
function drawn(marks: UnitMark[], { distance = 50, shown = true } = {}): number[][] {
  const mirror = new UnitMirror(8);
  mirror.apply(frameOf(1, [{ id: UNIT, def: 1, x: 0, y: 0 }]));
  const shapes = new DefShapes(2);
  shapes.set(1, [0, 0, 0], 10, true);
  const m = new UnitMarks();
  m.setDefs([undefined, { footprintX: 0, footprintZ: 0 } as UnitDefInfo]);
  m.set(marks);
  const cellOf = (picture: string) => CELLS[picture] ?? -1;
  m.build({ mirror, shapes, shown: () => shown, cellOf }, view(distance), 1);
  return Array.from({ length: m.count }, (_, i) => {
    const [x, y, , , half, , cell] = m.data.subarray(i * ICON_FLOATS) as unknown as number[];
    return [x, y, (half as number) * 2, cell].map((v) => Math.round((v as number) * 100) / 100);
  });
}

const REPEAT: UnitMark = { id: UNIT, mark: "repeat" };

test("a mark is above the unit, as wide as its elmos at that distance", () => {
  // 9 elmos are 18 pixels, half an elmo each: 5 and half its size above the bars, at 11.
  assert.deepEqual(drawn([REPEAT]), [[0, 18, 18, 1]]);
});

test("near, a mark grows no further; far, there is none", () => {
  assert.equal(drawn([REPEAT], { distance: 10 })[0]?.[2], 26);
  assert.deepEqual(drawn([REPEAT], { distance: 90 }), []);
});

test("a unit's marks stand side by side, a count at its picture's corner", () => {
  const cells = drawn([REPEAT, { id: UNIT, mark: "selfDestruct", count: 4 }]);
  assert.deepEqual(
    cells.map(([x, , , cell]) => [x, cell]),
    [
      [-4.5, 1],
      [4.5, 2],
      [8.55, 14],
    ],
  );
});

test("a unit that is not shown has none, nor has one whose picture is not loaded", () => {
  assert.deepEqual(drawn([REPEAT], { shown: false }), []);
  assert.deepEqual(drawn([{ id: UNIT, mark: "idle" }]), []);
});

test("a rank has its own picture", () => {
  assert.equal(drawn([{ id: UNIT, mark: "rank", rank: 7 }])[0]?.[3], 20);
});
