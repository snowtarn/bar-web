import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { profileAndScale } from "./device.mjs";

let saved;
beforeEach(() => {
  saved = { devicePixelRatio: globalThis.devicePixelRatio, screen: globalThis.screen };
});
afterEach(() => {
  globalThis.devicePixelRatio = saved.devicePixelRatio;
  globalThis.screen = saved.screen;
});

function phone() {
  globalThis.devicePixelRatio = 3;
  globalThis.screen = { width: 844, height: 390 };
}

function fakeViewer() {
  const scales = [];
  return {
    scales,
    caps: { timestamps: false },
    renderScale: null,
    setRenderScale: (scale) => scales.push(scale),
    setMinimapRate: () => {},
  };
}

test("a phone draws at less than its own pixel ratio, adaptively", () => {
  phone();
  const viewer = fakeViewer();
  const { profile } = profileAndScale(viewer, null, new URLSearchParams(""));
  profile.stop();
  const scale = viewer.scales.at(-1);
  assert.equal(scale.adaptive, true);
  assert.ok(scale.bounds.max < 3, `max ${scale.bounds.max}`);
});

test("the address's scale wins over the profile's bounds", () => {
  phone();
  const viewer = fakeViewer();
  const { profile } = profileAndScale(viewer, null, new URLSearchParams("scale=1"));
  profile.stop();
  assert.equal(viewer.scales.at(-1).ratio, 1);
});
