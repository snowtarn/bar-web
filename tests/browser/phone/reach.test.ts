import assert from "node:assert/strict";
import { test } from "node:test";
import { type ControlSample, verdict } from "./reach.ts";

function control(name: string, more: Partial<ControlSample> = {}): ControlSample {
  return {
    name,
    rect: { x: 10, y: 10, width: 48, height: 48 },
    hits: [true, true, true, true, true],
    coveredBy: null,
    scrolls: false,
    inWindow: true,
    touchTarget: true,
    ...more,
  };
}

const covered = { hits: [false, false, false, false, false] };

test("a control that some point reaches is fine", () => {
  assert.deepEqual(
    verdict([control("play", { hits: [false, true, false, false, false] })], 44),
    [],
  );
});

test("a control no point reaches is covered", () => {
  assert.deepEqual(
    verdict([control("play", covered)], 44).map((p) => p.problem),
    ["covered"],
  );
});

test("covered by a panel whose close button is reachable is fine; otherwise not", () => {
  const under = control("row", { ...covered, coveredBy: "#bar-menu" });
  assert.deepEqual(verdict([under, control("#bar .gear")], 44), []);
  assert.equal(verdict([under, control("#bar .gear", covered)], 44).length, 2);
});

test("out of the window is a problem unless its panel scrolls", () => {
  assert.equal(verdict([control("gear", { inWindow: false })], 44)[0]?.problem, "off-screen");
  assert.deepEqual(verdict([control("row", { inWindow: false, scrolls: true })], 44), []);
});

test("a touch target under the minimum is too small", () => {
  const small = control("toggle", { rect: { x: 0, y: 0, width: 28, height: 28 } });
  assert.deepEqual(
    verdict([small], 44).map((p) => [p.problem, p.detail]),
    [["small", "28x28"]],
  );
  assert.deepEqual(verdict([small], 24), []);
});

test("a control in a dense view needs only the compact touch size", () => {
  const small = { rect: { x: 0, y: 0, width: 200, height: 28 } };
  assert.deepEqual(verdict([control("row", { ...small, compact: true })], 44), []);
  assert.equal(verdict([control("button", small)], 44).length, 1);
});
