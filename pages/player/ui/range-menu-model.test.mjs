import assert from "node:assert/strict";
import { test } from "node:test";
import { RANGE_TOGGLES } from "../features/range-settings.mjs";
import { rangeMenu } from "./range-menu-model.mjs";

const names = (state) => rangeMenu(RANGE_TOGGLES, state).map((t) => t.name);
const labelOf = (state, name) =>
  rangeMenu(RANGE_TOGGLES, state).find((t) => t.name === name)?.label;

test("the coverage view and the engine-only fields are not in the menu", () => {
  const all = names({ fog: true, metalSpots: true });
  assert.ok(!all.includes("coverageview") && !all.includes("reclaimfields"));
});

test("the reclaim fields are in the menu where the page can ask the running game", () => {
  assert.ok(names({ fog: false, metalSpots: false, engineData: true }).includes("reclaimfields"));
});

test("own defence needs a team's fog", () => {
  assert.ok(!names({ fog: false, metalSpots: true }).includes("allydefence"));
  assert.ok(names({ fog: true, metalSpots: true }).includes("allydefence"));
});

test("metal values need the metal spots", () => {
  assert.ok(!names({ fog: false, metalSpots: false }).includes("metalvalues"));
  assert.ok(names({ fog: false, metalSpots: true }).includes("metalvalues"));
});

test("the defences are named for the view: all, or the shown team's and the others'", () => {
  assert.equal(labelOf({ fog: false, metalSpots: true }, "defencerange"), "Defence");
  assert.equal(labelOf({ fog: true, metalSpots: true }, "defencerange"), "Other teams' defence");
  assert.equal(labelOf({ fog: true, metalSpots: true }, "allydefence"), "Shown team's defence");
});
