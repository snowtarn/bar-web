import assert from "node:assert/strict";
import { test } from "node:test";
import { phoneBarSettings, phonePanels, startPreset, uiScaleOf } from "./phone-defaults.mjs";

const PHONE = { coarse: true, width: 740, height: 360 };

test("BAR's panels are larger on a phone, a little larger on a tablet, as they are on a computer", () => {
  assert.equal(uiScaleOf(PHONE), 1.8);
  assert.equal(uiScaleOf({ coarse: true, width: 1280, height: 800 }), 1.2);
  assert.equal(uiScaleOf({ coarse: false, width: 740, height: 360 }), 1);
  assert.equal(uiScaleOf({ coarse: true, width: 360, height: 740 }), 1.8); // started upright
});

test("a touch screen starts with the low preset and BAR's music off, a computer with neither", () => {
  assert.equal(startPreset(true, "medium"), "low");
  assert.equal(startPreset(false, "medium"), "medium");
  assert.deepEqual(phoneBarSettings(PHONE), { music: "0", ui_scale: "1.8" });
  assert.deepEqual(phoneBarSettings({ ...PHONE, coarse: false }), {});
});

test("a touch screen leaves BAR's order menu, top bar, players list, chat and menu buttons out, a computer none", () => {
  const files = [
    "gui_gridmenu.lua",
    "gui_ordermenu.lua",
    "gui_top_bar_buttons.lua",
    "gui_advplayerslist.lua",
    "gui_top_bar.lua",
    "gui_chat.lua",
  ];
  assert.deepEqual(phonePanels(true, files), ["gui_gridmenu.lua"]);
  assert.equal(phonePanels(false, files), null);
});

test("BAR's chat never draws in a phone's game: the page's own chat stands in for it", () => {
  assert.ok(!phonePanels(true, ["gui_chat.lua", "gui_info.lua"]).includes("gui_chat.lua"));
});

test("BAR's idle builders and control groups bars are left out on a phone, kept on a computer", () => {
  const files = ["gui_gridmenu.lua", "gui_idle_builders.lua", "gui_unitgroups.lua"];
  assert.deepEqual(phonePanels(true, files), ["gui_gridmenu.lua"]);
  assert.equal(phonePanels(false, files), null);
});
