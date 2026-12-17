import assert from "node:assert/strict";
import { test } from "node:test";
import { parseWithout, SWITCHES, withSwitchedOff } from "./switches.mjs";

function fakeViewer() {
  return {
    showPieces: true,
    showShots: true,
    showFeatures: true,
    showBars: true,
    showIcons: true,
    showBuilds: true,
    showGround: true,
  };
}

test("parses switch names, 'all' meaning every switch", () => {
  assert.deepEqual(parseWithout("icons,ground"), [["icons"], ["ground"]]);
  assert.deepEqual(parseWithout("all"), [Object.keys(SWITCHES)]);
  assert.deepEqual(parseWithout("none"), [[]]);
  assert.deepEqual(parseWithout(null), []);
});

test("refuses an unknown switch", () => {
  assert.throws(() => parseWithout("icons,sky"), /no switch named sky/);
});

test("turns the switches off for the work and back on after it", async () => {
  const viewer = fakeViewer();
  const seen = await withSwitchedOff(viewer, ["icons", "pieces"], async () => [
    viewer.showIcons,
    viewer.showPieces,
    viewer.showGround,
  ]);
  assert.deepEqual(seen, [false, false, true]);
  assert.equal(viewer.showIcons, true);
  assert.equal(viewer.showPieces, true);
});
