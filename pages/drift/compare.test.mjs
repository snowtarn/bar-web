import assert from "node:assert/strict";
import { test } from "node:test";
import { compare } from "./compare.mjs";

const PANEL = "luaui/widgets/panel.lua";
const HELPER = "luaui/widgets/helper.lua";
const BASE = {
  [PANEL]: 'VFS.Include("luaui/include/x.lua")\ngl.Rect() WG.spots.find()',
  [HELPER]: "WG.spots = {}\nWG.spots.find = f",
  "luaui/include/x.lua": "",
  "luaui/barwidgets.lua": "whInfo = {}",
};

const game = (files) => ({
  paths: Object.keys(files),
  has: (path) => path in files,
  text: async (path) => files[path] ?? "",
});

// The differences after `change` to the game's files.
const breaks = async (change, ours = []) => {
  const lists = {
    widgets: ["helper.lua"],
    panels: ["panel.lua"],
    support: [],
    supported: new Set(["Rect"]),
    hooks: { "luaui/barwidgets.lua": ["whInfo"] },
    ours,
  };
  const after = Object.fromEntries(
    Object.entries({ ...BASE, ...change }).filter(([, text]) => text !== null),
  );
  return (await compare(game(BASE), game(after), lists)).breaks;
};

test("the same files break nothing", async () => {
  assert.deepEqual(await breaks({}), []);
});

test("a listed widget that is gone", async () => {
  assert.deepEqual(await breaks({ [PANEL]: null }), ["panel.lua: gone"]);
});

test("a widget now off by default", async () => {
  const off = "function widget:GetInfo() return { enabled = false } end\n";
  assert.deepEqual(await breaks({ [HELPER]: off + BASE[HELPER] }), [
    "helper.lua: now off by default, so it is not loaded",
  ]);
});

test("a new unsupported gl call in a file a panel includes", async () => {
  assert.deepEqual(await breaks({ "luaui/include/x.lua": "gl.Rect() gl.UseShader(1)" }), [
    "panel.lua: new gl calls outside the 2D subset: UseShader",
  ]);
});

test("a WG key no longer provided", async () => {
  assert.deepEqual(await breaks({ [HELPER]: "" }), ["WG.spots: read, and no longer provided"]);
});

test("a WG member the page reads through an alias, no longer provided", async () => {
  const ours = ["local s = WG.spots\ns.find()"];
  assert.deepEqual(await breaks({ [HELPER]: "WG.spots = {}" }, ours), [
    "WG.spots.find: read, and no longer provided",
  ]);
});

test("a name of BAR's handler that is gone", async () => {
  assert.deepEqual(await breaks({ "luaui/barwidgets.lua": "-- whInfo\n" }), [
    'luaui/barwidgets.lua: "whInfo" is gone',
  ]);
});
