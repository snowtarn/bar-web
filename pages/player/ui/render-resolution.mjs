// The render scale of a page that draws with the renderer: the resolution setting applied to the
// renderer, and what it drew at.

import { renderScaleFor, scaleSetting } from "../../../renderer/ts/scene/dist/index.js";
import { resolutionSetting, startScale } from "./settings.mjs";

// shortSide in CSS pixels.
export function screenSize() {
  return { pixelRatio: devicePixelRatio, shortSide: Math.min(screen.width, screen.height) };
}

// From the address's scale= or the menu's setting; automatic within `bounds()`, a device
// profile's, by default within the screen's own.
export function renderResolution(viewer, params, size = screenSize(), bounds = () => undefined) {
  return resolutionSetting({
    pixelRatio: size.pixelRatio,
    start: scaleSetting(startScale(params)),
    apply: (setting) => viewer.setRenderScale(renderScaleFor(setting, size, bounds())),
  });
}

export function scaleReport(viewer) {
  const s = viewer.renderScale;
  return {
    pixelRatio: viewer.pixelRatio,
    canvas: [viewer.canvasWidth, viewer.canvasHeight],
    adaptive: s?.adaptive ?? false,
    changes: s?.changes ?? 0,
    lastChange: s?.lastChange ?? null,
    medianMs: s?.medianMs ?? null,
  };
}
