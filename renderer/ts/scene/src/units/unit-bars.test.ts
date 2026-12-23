import assert from "node:assert/strict";
import { test } from "node:test";
import { type UnitBar, UnitBars } from "./unit-bars.ts";

const drawn = (bar: Omit<UnitBar, "id">, frame = 0): number => {
  const bars = new UnitBars();
  bars.set([{ id: 7, ...bar }]);
  bars.advance(frame);
  return bars.valueOf(bars.barsOf(7)[0] as UnitBar);
};

test("a unit has the bars reported last, in their order", () => {
  const bars = new UnitBars();
  bars.set([{ id: 1, bar: "capture", value: 0.5 }]);
  bars.set([
    { id: 2, bar: "shield", value: 0.5 },
    { id: 2, bar: "stockpile", value: 3 },
  ]);
  assert.deepEqual(
    [1, 2].map((id) => bars.barsOf(id).map((b) => b.bar)),
    [[], ["shield", "stockpile"]],
  );
});

test("a reload fills between its two frames and is gone once it is done", () => {
  const at = (frame: number) => drawn({ bar: "reload", value: [100, 300] }, frame);
  assert.deepEqual([at(150), at(250), at(300), at(400)], [0.25, 0.75, 0, 0]);
});

test("a full shield has no bar, a full stockpile keeps its number", () => {
  assert.equal(drawn({ bar: "shield", value: 1 }), 0);
  assert.equal(drawn({ bar: "stockpile", value: 5 }), 5);
});

test("after a jump in time no bar is known", () => {
  const bars = new UnitBars();
  bars.set([{ id: 1, bar: "shield", value: 0.5 }]);
  bars.restart();
  assert.equal(bars.barsOf(1).length, 0);
});
