import assert from "node:assert/strict";
import { test } from "node:test";
import { renderResolution } from "./render-resolution.mjs";

const SCREEN = { pixelRatio: 2, shortSide: 900 };

function fakeViewer() {
  const scales = [];
  return { scales, setRenderScale: (scale) => scales.push(scale) };
}

test("the address's scale is applied to the renderer at once", () => {
  const viewer = fakeViewer();
  const resolution = renderResolution(viewer, new URLSearchParams("scale=1.5"), SCREEN);
  assert.equal(resolution.setting, 1.5);
  assert.equal(viewer.scales.at(-1).ratio, 1.5);
  assert.equal(viewer.scales.at(-1).adaptive, false);
});

test("without an address the scale is automatic within the screen's own ratio", () => {
  const viewer = fakeViewer();
  renderResolution(viewer, new URLSearchParams(""), SCREEN);
  assert.equal(viewer.scales.at(-1).adaptive, true);
  assert.equal(viewer.scales.at(-1).bounds.max, 2);
});

test("choosing a resolution in the menu changes the renderer's scale", () => {
  const viewer = fakeViewer();
  const resolution = renderResolution(viewer, new URLSearchParams(""), SCREEN);
  resolution.choose(1);
  assert.equal(viewer.scales.at(-1).ratio, 1);
});
