import assert from "node:assert/strict";
import { test } from "node:test";
import { keepBarConfig, startOfBarConfig, storedBarConfig, watchBarConfig } from "./bar-config.mjs";

function memory() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

test("nothing kept: no config and no widget data", () => {
  assert.deepEqual(storedBarConfig(memory()), { config: {}, widgetData: null });
});

test("what a run changes is kept, the page's own settings left out", () => {
  const storage = memory();
  keepBarConfig(
    { config: { ui_scale: "1.2", snd_volmaster: "30" }, widgetData: "return {a}" },
    storage,
  );
  keepBarConfig({ config: { ui_opacity: "0.5" } }, storage);
  assert.deepEqual(storedBarConfig(storage), {
    config: { ui_scale: "1.2", ui_opacity: "0.5" },
    widgetData: "return {a}",
  });
});

test("a damaged store counts as nothing kept", () => {
  const storage = memory();
  storage.setItem("bar-web.bar-config", "{oops");
  assert.deepEqual(storedBarConfig(storage), { config: {}, widgetData: null });
});

test("the next run starts from the kept settings, with BAR's file and the range widgets", () => {
  const storage = memory();
  keepBarConfig({ config: { ui_scale: "1.2" }, widgetData: "return {a}" }, storage);
  const seed = { snd_volmaster: "60", BarWebAttackRange: "1" };
  const start = startOfBarConfig(storage, seed);
  assert.equal(start.config.ui_scale, "1.2");
  assert.equal(start.config.snd_volmaster, "60");
  assert.deepEqual(start.files[0], { path: "LuaUI/Config/BYAR.lua", text: "return {a}" });
  // five range stand-ins, the frame rate switch and the reset widget
  assert.equal(start.files.filter((f) => f.path.startsWith("LuaUI/Widgets/web_")).length, 7);
});

test("changes of a run are kept and applied to the page", () => {
  const storage = memory();
  const volumes = [];
  const qualities = [];
  const target = {
    sound: { setVolume: (name, value) => volumes.push([name, value]) },
    ranges: { isOn: () => true, set() {} },
    viewer: { bars: { scale: 1, height: 1 } },
    quality: (name) => qualities.push(name),
  };
  const take = watchBarConfig({ target, start: { config: { snd_volmaster: "60" } }, storage });
  take({ config: { snd_volmaster: "30", ui_scale: "1.5" } });
  assert.deepEqual(volumes, [["master", 0.3]]);
  assert.deepEqual(storedBarConfig(storage).config, { ui_scale: "1.5" });
});

test("kept settings apply at the start: the quality preset and the health bars", () => {
  const storage = memory();
  keepBarConfig(
    {
      config: { graphicsPreset: "low" },
      widgetData: 'return { data = { ["Health Bars GL4"] = { barScale = 1.6, }, } }',
    },
    storage,
  );
  const qualities = [];
  const viewer = { bars: { scale: 1, height: 1 } };
  const target = {
    sound: { setVolume() {} },
    ranges: { isOn: () => true, set() {} },
    viewer,
    quality: (name) => qualities.push(name),
  };
  watchBarConfig({ target, start: { config: {} }, storage });
  assert.deepEqual(qualities, ["low"]);
  assert.equal(viewer.bars.scale, 1.6);
});

test("the window starts from BAR's own icon settings, under what is kept", () => {
  const storage = memory();
  assert.equal(startOfBarConfig(storage, {}).config.UnitIconScaleUI, "1.15");
  keepBarConfig({ config: { UnitIconScaleUI: "2" } }, storage);
  assert.equal(startOfBarConfig(storage, {}).config.UnitIconScaleUI, "2");
});

test("BAR's start-up is told that its one-time defaults are set", () => {
  assert.ok(Number(startOfBarConfig(memory(), {}).config.version) >= 1000);
});

test("the quality preset the page starts with is under what is kept", () => {
  const storage = memory();
  const seed = {};
  assert.equal(
    startOfBarConfig(storage, seed, { graphicsPreset: "medium" }).config.graphicsPreset,
    "medium",
  );
  keepBarConfig({ config: { graphicsPreset: "ultra" } }, storage);
  assert.equal(
    startOfBarConfig(storage, seed, { graphicsPreset: "medium" }).config.graphicsPreset,
    "ultra",
  );
});

test("BAR's saved metal values default does not switch them off at load or on other changes", () => {
  const storage = memory();
  const off = "return { data = { Metalspots = { showValue = false, }, } }";
  keepBarConfig({ config: {}, widgetData: off }, storage);
  const set = [];
  const target = {
    sound: { setVolume() {} },
    ranges: { isOn: () => true, set: (...args) => set.push(args) },
    viewer: { bars: { scale: 1, height: 1 } },
    quality() {},
  };
  const take = watchBarConfig({ target, start: { config: {} }, storage });
  take({ config: {}, widgetData: `${off} ` });
  assert.deepEqual(set, []);
  take({ config: {}, widgetData: off.replace("false", "true") });
  assert.deepEqual(set, [["metalvalues", true]]);
});
