import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundMode, backgroundPlan } from "./background-plan.mjs";

const entries = ["a", "b", "c", "d"].map((name) => ({ name }));
const names = (plan) => plan.map((e) => e.name);

test("needed: the models the engine opens first, each group in its order", () => {
  assert.deepEqual(names(backgroundPlan("needed", entries, new Set(["d", "b"]))), [
    "b",
    "d",
    "a",
    "c",
  ]);
});

test("any other mode keeps the plan as it is", () => {
  assert.deepEqual(backgroundPlan(null, entries, new Set(["d"])), entries);
});

test("the list names the unit models the engine opens, as paths of the game", () => {
  const plan = backgroundPlan("needed", [
    { name: "objects3d/other.s3o" },
    { name: "objects3d/airbomb.s3o" },
  ]);
  assert.deepEqual(names(plan), ["objects3d/airbomb.s3o", "objects3d/other.s3o"]);
});

test("a live game fetches the needed models first unless the request says otherwise", () => {
  assert.equal(backgroundMode(undefined, true), "needed");
  assert.equal(backgroundMode("plan", true), "plan");
  assert.equal(backgroundMode(undefined, false), null);
});
