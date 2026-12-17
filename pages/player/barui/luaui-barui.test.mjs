import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMITTED_PANELS,
  admittedLua,
  barUiFiles,
  barUiHandler,
  optionsLua,
  panelsOf,
  supportPasses,
} from "./luaui-barui.mjs";

test("the admission list names BAR's panels the skirmish draws", () => {
  assert.deepEqual(
    ADMITTED_PANELS.map((p) => p.file),
    [
      "gui_gridmenu.lua",
      "gui_ordermenu.lua",
      "gui_top_bar.lua",
      "gui_info.lua",
      "gui_tooltip.lua",
      "gui_top_bar_buttons.lua",
      "gui_keybind_info.lua",
      "gui_idle_builders.lua",
      "gui_unitgroups.lua",
      "gui_advplayerslist.lua",
      "gui_options.lua",
      "gui_chat.lua",
      "gui_advplayerslist_music_new.lua",
      "gui_mission_info.lua",
    ],
  );
});

test("the admission list reaches the bridge as a Lua table from file to budget", () => {
  const lua = admittedLua([{ file: "gui_a.lua", budget: { ms: 1.5, bytes: 1000 } }]);
  assert.equal(lua, 'return {\n  ["gui_a.lua"] = { ms = 1.5, bytes = 1000 },\n}\n');
});

test("the handler loads the admitted panels and their support beside the whitelist", () => {
  const text = barUiHandler(["unit_a.lua"]);
  const files = [
    "unit_a.lua",
    "gui_gridmenu.lua",
    "gui_flowui.lua",
    "api_unit_tracker_gl4.lua",
    "gui_center_n_select.lua", // BAR selects the commander at the start: its build menu shows
  ];
  for (const file of files) assert.ok(text.includes(`["${file}"] = true`), file);
});

test("a run may admit fewer panels: none leaves the bridge alone, without the panels' support", () => {
  assert.deepEqual(panelsOf(["gui_gridmenu.lua"]), ADMITTED_PANELS.slice(0, 1));
  const none = barUiHandler(["unit_a.lua"], ["none"]);
  assert.ok(!none.includes("gui_gridmenu.lua"));
  assert.ok(!none.includes("gui_flowui.lua"));
  assert.equal(admittedLua(panelsOf(["none"])), "return {\n\n}\n");
});

test("the bridge's options name the support widgets that load without a capability", () => {
  assert.equal(
    optionsLua({ passes: { "api_a.lua": "gl4" } }),
    'return { profile = false, passes = { ["api_a.lua"] = "gl4" }, pageMouse = {  }, notes = {  } }\n',
  );
  assert.deepEqual(supportPasses(), { "api_unit_tracker_gl4.lua": "gl4" });
});

test("the bridge's options name the widgets whose mouse is the page's", () => {
  assert.match(optionsLua({ pageMouse: ["cmd_a.lua"] }), /pageMouse = \{ "cmd_a.lua" \}/);
  const options = barUiFiles().find((f) => f.path.endsWith("options.lua")).text;
  assert.match(options, /pageMouse = \{ "cmd_customformations2.lua" \}/);
});

test("a panel that reads the order list for widgets the skirmish lacks names them", () => {
  const panels = [
    { file: "gui_a.lua", budget: { ms: 1, bytes: 2 }, assumes: ["Pregame UI", "X Y"] },
  ];
  assert.equal(
    admittedLua(panels),
    'return {\n  ["gui_a.lua"] = { ms = 1, bytes = 2, assumes = { "Pregame UI", "X Y" } },\n}\n',
  );
  assert.match(
    admittedLua(),
    /"gui_options.lua"\] = \{ ms = 5, bytes = 200000, assumes = \{ "Pregame UI"/,
  );
});

test("the bridge's options carry the rows of the settings window that do nothing here", () => {
  assert.match(optionsLua({ notes: ["ui.a", "ui.b"] }), /notes = \{ "ui.a", "ui.b" \}/);
  const options = barUiFiles().find((f) => f.path.endsWith("options.lua")).text;
  assert.match(options, /"ui.settings.option.vsync"/);
});
