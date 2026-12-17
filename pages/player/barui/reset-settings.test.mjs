import assert from "node:assert/strict";
import { test } from "node:test";
import { rangeSettings } from "../features/range-settings.mjs";
import { applyConfig, seedConfig } from "./option-settings.mjs";
import { resetPageSettings, resetWidgetText } from "./reset-settings.mjs";

function memory(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  };
}

// A page whose range toggles are off, in `storage`, and a sound that counts its resets.
function changedPage(storage) {
  const ranges = rangeSettings({ params: new URLSearchParams(), storage });
  ranges.set("sensorrange", false);
  const sound = { resets: 0, reset: () => sound.resets++ };
  return { ranges, sound };
}

test("resetting puts the ranges and the sound back and forgets BAR's saved settings", () => {
  const storage = memory({ "bar-web.bar-config": "{}", "bar-web.skirmish-map": "pinewood" });
  const { ranges, sound } = changedPage(storage);
  resetPageSettings({ ranges, sound, storage });
  assert.equal(ranges.isOn("sensorrange"), true);
  assert.equal(sound.resets, 1);
  assert.deepEqual(storage.keys(), ["bar-web.skirmish-map"]);
});

test("the window's reset key resets the page, after the other changes", () => {
  const calls = [];
  const target = {
    sound: { setVolume: () => calls.push("volume") },
    ranges: { isOn: () => true, set() {} },
    reset: () => calls.push("reset"),
    viewer: {},
    quality() {},
  };
  applyConfig({ BarWebReset: "1" }, {}, target);
  applyConfig({ BarWebReset: "1" }, { BarWebReset: "1" }, target);
  assert.deepEqual(calls, ["reset"]);
});

test("the window starts from every range on, so the stand-ins start on", () => {
  const ranges = rangeSettings({ params: new URLSearchParams(), storage: memory() });
  const config = seedConfig({ sound: { master: 0.6, effects: 1 }, ranges });
  const keys = Object.keys(config).filter((k) => k.endsWith("Range"));
  assert.equal(keys.length, 5);
  assert.ok(keys.every((k) => config[k] === "1"));
});

test("the reset widget raises its key when the option is chosen", () => {
  const text = resetWidgetText();
  assert.match(text, /Spring\.SetConfigInt\("BarWebReset"/);
  assert.match(text, /WG\.options/);
});
