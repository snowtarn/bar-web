import assert from "node:assert/strict";
import { test } from "node:test";
import { applyConfig, seedConfig } from "./option-settings.mjs";
import { OVERLAY_KEY, overlayStart, overlayWidgetText } from "./overlay-setting.mjs";

function memory(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
}

test("the address decides whether the information starts on, else the device's choice", () => {
  const storage = memory({ "bar-web.overlay": "on" });
  assert.equal(overlayStart(new URLSearchParams(""), storage), true);
  assert.equal(overlayStart(new URLSearchParams("overlay=0"), storage), false);
  assert.equal(overlayStart(new URLSearchParams("overlay=1"), memory()), true);
  assert.equal(overlayStart(new URLSearchParams(""), memory()), false);
});

test("the window starts from the information's state", () => {
  const page = { sound: { master: 1 }, ranges: { isOn: () => true } };
  assert.equal(seedConfig({ ...page, overlay: true })[OVERLAY_KEY], "1");
  assert.equal(seedConfig({ ...page, overlay: false })[OVERLAY_KEY], "0");
});

test("the switch in the window sets the page's information", () => {
  const seen = [];
  const frameInfo = { set: (on) => seen.push(on) };
  applyConfig({ [OVERLAY_KEY]: "1" }, { [OVERLAY_KEY]: "0" }, { frameInfo });
  applyConfig({ [OVERLAY_KEY]: "1" }, { [OVERLAY_KEY]: "1" }, { frameInfo });
  applyConfig({ [OVERLAY_KEY]: "0" }, { [OVERLAY_KEY]: "1" }, { frameInfo });
  assert.deepEqual(seen, [true, false]);
});

test("the widget adds one switch, starting where the page is", () => {
  const on = overlayWidgetText(true);
  assert.match(on, /name = "Show frame rate and times"/);
  assert.match(on, /value = true/);
  assert.match(overlayWidgetText(false), /value = false/);
  assert.match(on, /Spring\.SetConfigInt\("BarWebOverlay"/);
});
