import assert from "node:assert/strict";
import { test } from "node:test";
import { barOf, cellOf, net, short, sliderLine, weatherLine } from "./phone-resources-model.mjs";

test("stocks are short: whole numbers, then thousands", () => {
  assert.deepEqual([short(950.4), short(10400), short(125000)], ["950", "10.4k", "125k"]);
});

test("the net income is signed", () => {
  assert.deepEqual([net(5, 2), net(2, 5), net(3, 3)], ["+3", "-3", "0"]);
});

test("a cell holds the stock's fill, share level and whether it runs low or loses", () => {
  const cell = cellOf({ cur: 50, stor: 1000, income: 1, expense: 4, share: 0.8 });
  assert.deepEqual(cell, {
    text: "50",
    max: "/ 1000",
    net: "-3",
    fill: 0.05,
    share: 0.8,
    low: true,
    losing: true,
  });
});

test("a missing stock is a dash, and the bar carries the converters' level", () => {
  assert.equal(cellOf(null).text, "-");
  assert.equal(barOf({ metal: null, energy: null, conv: 0.75 }).conv, 0.75);
});

test("the sliders' lines are clamped as BAR's top bar clamps them", () => {
  assert.equal(sliderLine("metal", 140), "setshare metal 1.00");
  assert.equal(sliderLine("energy", 33), "setshare energy 0.33");
  assert.deepEqual(
    [sliderLine("conv", 5), sliderLine("conv", 95), sliderLine("conv", 60)],
    ["setconv 12", "setconv 88", "setconv 60"],
  );
});

test("the weather line names the wind's strength and range and the tides", () => {
  const wind = { now: 7.25, min: 0, max: 20 };
  assert.equal(weatherLine({ wind, tidal: 15 }), "Wind 7 (0 to 20) · Tidal 15");
  assert.equal(weatherLine({ wind, tidal: 0 }), "Wind 7 (0 to 20)");
  assert.equal(weatherLine({}), "");
});
