import assert from "node:assert/strict";
import { test } from "node:test";
import { barMinimapSize, leftOfPanel, minimapSettings } from "./minimap-size-model.mjs";

const view = { width: 1440, height: 810 };

test("a wide map is as wide as the room before the top bar allows", () => {
  const size = barMinimapSize({ view, map: { width: 2000, height: 1000 }, topbarLeft: 437 });
  assert.deepEqual(size, { width: 419, height: 209 });
});

test("a square map is as tall as the option allows", () => {
  const size = barMinimapSize({ view, map: { width: 1000, height: 1000 }, topbarLeft: 437 });
  assert.deepEqual(size, { width: 259, height: 259 });
});

test("without a top bar a quarter of the width is the limit", () => {
  const size = barMinimapSize({ view, map: { width: 4000, height: 1000 } });
  assert.equal(size.width, 360);
  assert.equal(size.height, 90);
});

test("the option scales a map that is not limited by width", () => {
  const map = { width: 1000, height: 1000 };
  assert.equal(barMinimapSize({ view, map, maxHeight: 0.4, topbarLeft: 437 }).height, 324);
});

test("the top bar's left edge is the leftmost of its pictures", () => {
  const pictures = [
    { panel: "gui_top_bar.lua", rect: [668, 0, 892, 31] },
    { panel: "gui_top_bar.lua", rect: [437, 0, 661, 31] },
    { panel: "gui_info.lua", rect: [0, 0, 10, 10] },
  ];
  assert.equal(leftOfPanel(pictures, "gui_top_bar.lua"), 437);
  assert.equal(leftOfPanel(pictures, "gui_unitgroups.lua"), null);
});

test("the option takes positive numbers only", () => {
  const settings = minimapSettings();
  settings.set(0.4);
  settings.set(Number.NaN);
  assert.equal(settings.maxHeight, 0.4);
});
