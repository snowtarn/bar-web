import assert from "node:assert/strict";
import { test } from "node:test";
import { feature } from "./manifest.mjs";

const minimal = { id: "f", modes: ["skirmish"], devices: ["desktop"], create: () => ({}) };

test("a manifest gets the defaults it leaves out", () => {
  const f = feature(minimal);
  assert.deepEqual([f.needs, f.defaultOn, f.actions, f.parts, f.priority], [[], true, [], [], 0]);
});

test("a manifest's own values stay", () => {
  const f = feature({ ...minimal, defaultOn: false, actions: ["stop"], priority: 5 });
  assert.deepEqual([f.defaultOn, f.actions, f.priority], [false, ["stop"], 5]);
});

test("a manifest with missing or unknown values is refused with each named", () => {
  assert.throws(() => feature({ ...minimal, id: "" }), /no id/);
  assert.throws(() => feature({ ...minimal, modes: [] }), /no modes/);
  assert.throws(() => feature({ ...minimal, devices: ["watch"] }), /unknown devices: watch/);
  assert.throws(() => feature({ ...minimal, needs: ["telepathy"] }), /unknown needs: telepathy/);
  assert.throws(() => feature({ ...minimal, create: undefined }), /no create\(\)/);
});
