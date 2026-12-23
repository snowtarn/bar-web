import assert from "node:assert/strict";
import { test } from "node:test";
import { barEnd } from "./phone-bar-model.mjs";

const COLUMN = { left: 272, right: 384 };
const cell = (rect, panel = "gui_gridmenu.lua") => ({ panel, rect });

test("the bar ends above a build menu that reaches under it", () => {
  const cells = [cell([212, 410, 316, 510]), cell([212, 306, 316, 408]), cell([4, 306, 108, 408])];
  assert.equal(barEnd(cells, COLUMN), 296);
});

test("the bar keeps the whole height beside a build menu, over other panels and with none", () => {
  assert.equal(barEnd([cell([4, 306, 108, 408])], COLUMN), null);
  assert.equal(barEnd([cell([4, 690, 390, 844], "gui_info.lua")], COLUMN), null);
  assert.equal(barEnd([], COLUMN), null);
});
