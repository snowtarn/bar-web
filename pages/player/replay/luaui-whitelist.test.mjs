import assert from "node:assert/strict";
import { test } from "node:test";
import { WIDGET_FILES, WIDGETS, whitelistHandler } from "./luaui-whitelist.mjs";

test("every widget has its file name, a reason and no duplicate", () => {
  for (const [file, reason] of WIDGETS) {
    assert.match(file, /^[a-z0-9_]+\.lua$/, file);
    assert.ok(reason.length > 10, `${file} has no reason`);
  }
  assert.equal(new Set(WIDGET_FILES).size, WIDGET_FILES.length);
});

test("the list holds no drawn, mouse-driven or sound widget", () => {
  const prefixes = ["gui_", "gfx_", "snd_", "camera_", "dbg_", "map_"];
  for (const file of WIDGET_FILES) assert.ok(!prefixes.some((p) => file.startsWith(p)), file);
});

test("the handler names each listed file and nothing else", () => {
  const text = whitelistHandler(["cmd_a.lua", "unit_b.lua"]);
  assert.match(text, /\["cmd_a\.lua"\] = true/);
  assert.match(text, /\["unit_b\.lua"\] = true/);
  assert.doesNotMatch(text, /cmd_no_duplicate_orders/);
});

test("the handler runs BAR's main.lua and puts VFS.DirList back", () => {
  const text = whitelistHandler();
  assert.match(text, /VFS\.LoadFile\(STARTUP, VFS\.ZIP\)/);
  assert.match(text, /VFS\.DirList = dirList/);
});
