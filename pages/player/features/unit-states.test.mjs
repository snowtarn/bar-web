import assert from "node:assert/strict";
import { test } from "node:test";
import { barsOf, statesOf, teachHidingDamage, unitStates, wreckBarsOf } from "./unit-states.mjs";

test("a paralysed unit has its share, a cloaked one is cloaked, and a unit may be both", () => {
  assert.deepEqual(statesOf({ paralysed: "11 25 12 130", cloaked: "10 12" }), [
    { id: 11, paralysis: 0.25, cloaked: false },
    { id: 12, paralysis: 1.3, cloaked: true },
    { id: 10, paralysis: 0, cloaked: true },
  ]);
});

test("empty lists are no units", () => {
  assert.deepEqual(statesOf({ paralysed: "", cloaked: "" }), []);
});

test("each list of the answer is bars of its kind", () => {
  const answer = { shields: "5 40", reloads: "6 100 400", stockpiles: "5 2.25", captures: "7 10" };
  assert.deepEqual(barsOf(answer), [
    { id: 5, bar: "shield", value: 0.4 },
    { id: 6, bar: "reload", value: [100, 400] },
    { id: 5, bar: "stockpile", value: 2.25 },
    { id: 7, bar: "capture", value: 0.1 },
  ]);
});

test("a wreck's bars follow one another", () => {
  assert.deepEqual(wreckBarsOf({ reclaimed: "9 75 4 20", resurrected: "9 50" }), [
    { id: 4, bar: "reclaim", value: 0.2 },
    { id: 9, bar: "resurrect", value: 0.5 },
    { id: 9, bar: "reclaim", value: 0.75 },
  ]);
});

test("the renderer is told which definitions hide their damage", async () => {
  const told = [];
  const units = Promise.resolve(
    new Map([
      [1, { id: 1 }],
      [2, { id: 2, hidesDamage: true }],
    ]),
  );
  teachHidingDamage({ setHidingDamage: (ids) => told.push(ids) }, { units });
  await units;
  assert.deepEqual(told, [[2]]);
});

const NOTHING = {
  paralysed: "",
  cloaked: "",
  shields: "",
  reloads: "",
  stockpiles: "",
  captures: "",
  reclaimed: "",
  resurrected: "",
};

test("the renderer is given LuaUI's units, bars and wrecks, and none once it stops", async () => {
  const given = [];
  const ids = (list) => list.map((s) => s.id);
  const viewer = {
    setUnitStates: (states) => given.push(ids(states)),
    setUnitBars: (bars) => given.push(ids(bars)),
    setWreckBars: (bars) => given.push(ids(bars)),
  };
  const query = async () => ({ ...NOTHING, cloaked: "7", shields: "8 50", reclaimed: "9 75" });
  const running = unitStates.create({ viewer, query });
  while (given.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  running.stop();
  assert.deepEqual(
    [given.slice(0, 3), given.slice(-3)],
    [
      [[7], [8], [9]],
      [[], [], []],
    ],
  );
});
