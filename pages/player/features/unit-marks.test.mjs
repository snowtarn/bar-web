import assert from "node:assert/strict";
import { test } from "node:test";
import { marksOf, unitMarks } from "./unit-marks.mjs";

test("each letter is a mark of its unit, a number after it its count or rank", () => {
  assert.deepEqual(marksOf({ marks: "7 s4r 9 zx12" }), [
    { id: 7, mark: "selfDestruct", count: 4 },
    { id: 7, mark: "repeat" },
    { id: 9, mark: "idle" },
    { id: 9, mark: "rank", rank: 12 },
  ]);
});

test("an empty answer is no marks", () => {
  assert.deepEqual(marksOf({ marks: "" }), []);
});

test("the renderer is given LuaUI's marks, and none once it stops", async () => {
  const given = [];
  const viewer = { setUnitMarks: (marks) => given.push(marks.map((m) => m.mark)) };
  const running = unitMarks.create({ viewer, query: async () => ({ marks: "3 w" }) });
  while (given.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  running.stop();
  assert.deepEqual([given[0], given.at(-1)], [["waiting"], []]);
});
