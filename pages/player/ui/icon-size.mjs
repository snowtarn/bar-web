// The menu's icon size: the engine's UnitIconScaleUI, shown as a share of BAR's 1.05 and kept
// where BAR's options window keeps it (barui/bar-config-store.mjs), so both share one choice.

import { element, tagEvent } from "../../ui/dom.mjs";
import { keepConfigKey, storedBarConfig } from "../barui/bar-config-store.mjs";

const KEY = "UnitIconScaleUI";
export const ICON_SCALES = Object.freeze({ min: 0.85, max: 3, bar: 1.05 });
// Per cent of BAR's, starting at a multiple of 5 so 100 is a step; scaleOf clamps the ends.
export const SLIDER = Object.freeze({ min: 80, max: 290, step: 5 });

export const percentOf = (scale) => Math.round((scale / ICON_SCALES.bar) * 100);

export function scaleOf(percent) {
  const scale = (percent / 100) * ICON_SCALES.bar;
  return Math.min(ICON_SCALES.max, Math.max(ICON_SCALES.min, scale));
}

export function keptIconScale(storage) {
  const scale = Number(storedBarConfig(storage).config[KEY]);
  return scale >= ICON_SCALES.min && scale <= ICON_SCALES.max ? scale : ICON_SCALES.bar;
}

export function keepIconScale(scale, storage) {
  keepConfigKey(KEY, String(scale), storage);
}

export function iconSizeSlider(viewer, storage) {
  if (!viewer) return null;
  viewer.iconRule = { scale: keptIconScale(storage) };
  const input = element("input", {
    type: "range",
    min: String(SLIDER.min),
    max: String(SLIDER.max),
    step: String(SLIDER.step),
    title: "The size of unit icons, seen from far",
    className: "icon-size menu-level",
  });
  input.setAttribute("aria-label", "Icon size");
  tagEvent(input, "setting", { item: "icon_size", read: "value" });
  const shown = element("span", { className: "volume-value" });
  input.addEventListener("input", () => {
    const scale = scaleOf(Number(input.value));
    viewer.iconRule = { scale };
    keepIconScale(scale, storage);
    shown.textContent = `${input.value}%`;
  });
  const slider = element("label", { className: "slider" }, [
    element("span", { className: "volume-name", textContent: "Icon size" }),
    input,
    shown,
  ]);
  markIconSize(slider, viewer);
  return element("div", { className: "sliders" }, [slider]);
}

export function markIconSize(slider, viewer) {
  const input = slider?.querySelector("input.icon-size");
  if (!input || input === globalThis.document?.activeElement) return;
  const percent = String(percentOf(viewer.iconRule?.scale ?? ICON_SCALES.bar));
  input.value = percent;
  input.nextElementSibling.textContent = `${percent}%`;
}
