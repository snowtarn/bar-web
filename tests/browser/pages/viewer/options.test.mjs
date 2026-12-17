import assert from "node:assert/strict";
import { test } from "node:test";
import { measures, testOptions } from "./options.mjs";

const optionsOf = (query) => testOptions(new URLSearchParams(query));

test("without parameters nothing is checked or measured", () => {
  assert.deepEqual(optionsOf(""), {
    checkFrame: null,
    measureSeconds: 20,
    benchFrames: 300,
    benchPause: false,
    captureFrames: [],
    captureViews: [],
    unitCounts: [],
    battleFrames: [],
    speedBefore: 0,
    speedAfter: 0,
    stopWhenMeasured: false,
    orderCheck: false,
  });
  assert.equal(measures(optionsOf("")), false);
});

test("the checks and measurements are read from the address", () => {
  const query =
    "check=30&measure=5&bench=0&benchpause=1&stop=measured&at=500,2000&atframe=9000&before=12&after=8&ordercheck=1";
  assert.deepEqual(optionsOf(query), {
    checkFrame: 30,
    measureSeconds: 5,
    benchFrames: 0,
    benchPause: true,
    captureFrames: [],
    captureViews: [],
    unitCounts: [500, 2000],
    battleFrames: [9000],
    speedBefore: 12,
    speedAfter: 8,
    stopWhenMeasured: true,
    orderCheck: true,
  });
});

test("capture takes one frame or several, and views by ally team or all", () => {
  assert.deepEqual(optionsOf("capture=900").captureFrames, [900]);
  assert.deepEqual(optionsOf("capture=900,1800").captureFrames, [900, 1800]);
  assert.deepEqual(optionsOf("captureviews=1,all").captureViews, [1, -1]);
});

test("a check or stopping once measured makes a measured run", () => {
  assert.equal(measures(optionsOf("check=900")), true);
  assert.equal(measures(optionsOf("stop=measured")), true);
  assert.equal(measures(optionsOf("capture=900")), false);
});

test("a bad number is refused", () => {
  assert.throws(() => optionsOf("measure=-1"), /not a whole number/);
});
