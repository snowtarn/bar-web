import assert from "node:assert/strict";
import { test } from "node:test";
import { choosable, guardResult, labelOf, tooltipTexts } from "./ui-check.mjs";

const report = (problems) => ({ panels: [], refused: [], problems });

test("the guard passes without problems", () => {
  assert.equal(guardResult(report([])).ok, true);
});

test("a refused call or a draw over budget fails the check", () => {
  assert.equal(guardResult(report(["gui_gridmenu.lua: UseShader refused 1×"])).ok, false);
});

test("a label is found by its text", () => {
  const labels = [
    { text: " Move", at: [1, 2] },
    { text: "Stop", at: [3, 4] },
  ];
  assert.deepEqual(labelOf(labels, "Move").at, [1, 2]);
  assert.equal(labelOf(labels, "Fight"), null);
});

test("the tooltip's texts are its panel's, each once; blank ones are not", () => {
  const labels = [
    { text: "Move", panel: "gui_ordermenu.lua" },
    { text: "Move a unit", panel: "gui_tooltip.lua" },
    { text: "Move a unit", panel: "gui_tooltip.lua" },
    { text: " ", panel: "gui_tooltip.lua" },
  ];
  assert.deepEqual(tooltipTexts(labels), ["Move a unit"]);
});

test("a building is chosen by a picture after the first that is no extractor", () => {
  const pictures = ["unitpics/armsolar.dds", "unitpics/ARMMEX.DDS", "unitpics/armwin.dds"].map(
    (texture) => ({ texture }),
  );
  assert.equal(choosable(pictures).texture, "unitpics/armwin.dds");
  assert.equal(choosable(pictures.slice(0, 2)), undefined);
});
