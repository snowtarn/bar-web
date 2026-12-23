// The menu's icon size: the engine's UnitIconScaleUI, shown as a share of BAR's 1.15 and kept
// where BAR's options window keeps it (barui/bar-config-store.mjs), so both share one choice.
// Below BAR's own smallest there is one more choice, 0: no icons (icon-rule.ts iconsOff).

import { element, tagTracked } from "../../ui/dom.mjs";
import { track } from "../../usage/track.mjs";
import { keepConfigKey, storedBarConfig } from "../barui/bar-config-store.mjs";

const KEY = "UnitIconScaleUI";
export const ICON_SCALES = Object.freeze({ min: 0.85, max: 3, bar: 1.15 });
const STEP = 5;
const SMALLEST = 70; // a multiple of STEP so that 100 is a step; scaleOf clamps the ends
const LARGEST = 265;
// The slider's steps, per cent of BAR's: off, then BAR's range.
export const PERCENTS = Object.freeze([
  0,
  ...Array.from({ length: (LARGEST - SMALLEST) / STEP + 1 }, (_, i) => SMALLEST + i * STEP),
]);

export const percentOf = (scale) => Math.round((scale / ICON_SCALES.bar) * 100);

export function scaleOf(percent) {
  if (percent === 0) return 0;
  const scale = (percent / 100) * ICON_SCALES.bar;
  return Math.min(ICON_SCALES.max, Math.max(ICON_SCALES.min, scale));
}

// The slider's step nearest to a scale; only 0 is off.
export function stepOf(scale) {
  if (scale === 0) return 0;
  const off = (step) => Math.abs(scaleOf(PERCENTS[step]) - scale);
  let nearest = 1;
  for (let step = 2; step < PERCENTS.length; step++) if (off(step) < off(nearest)) nearest = step;
  return nearest;
}

const sizeText = (percent) => (percent === 0 ? "Off" : `${percent}%`);

const isScale = (scale) => scale === 0 || (scale >= ICON_SCALES.min && scale <= ICON_SCALES.max);

export function keptIconScale(storage) {
  const kept = storedBarConfig(storage).config[KEY];
  const scale = kept === undefined || kept === "" ? Number.NaN : Number(kept);
  return isScale(scale) ? scale : ICON_SCALES.bar;
}

export function keepIconScale(scale, storage) {
  keepConfigKey(KEY, String(scale), storage);
}

export function iconSizeSlider(viewer, storage) {
  if (!viewer) return null;
  viewer.iconRule = { scale: keptIconScale(storage) };
  const input = element("input", {
    type: "range",
    min: "0",
    max: String(PERCENTS.length - 1),
    step: "1",
    title: "The size of unit icons, seen from far",
    className: "icon-size menu-level",
  });
  input.setAttribute("aria-label", "Icon size");
  tagTracked(input, "setting");
  const shown = element("span", { className: "volume-value" });
  const chosen = () => PERCENTS[Number(input.value)];
  input.addEventListener("input", () => {
    const scale = scaleOf(chosen());
    viewer.iconRule = { scale };
    keepIconScale(scale, storage);
    showSize(input, chosen());
  });
  input.addEventListener("change", () =>
    track("setting", { item: "icon_size", value: String(chosen()) }),
  );
  const slider = element("label", { className: "slider" }, [
    element("span", { className: "volume-name", textContent: "Icon size" }),
    input,
    shown,
  ]);
  markIconSize(slider, viewer);
  return element("div", { className: "sliders" }, [slider]);
}

function showSize(input, percent) {
  const text = sizeText(percent);
  input.nextElementSibling.textContent = text;
  input.setAttribute("aria-valuetext", text);
}

export function markIconSize(slider, viewer) {
  const input = slider?.querySelector("input.icon-size");
  if (!input || input === globalThis.document?.activeElement) return;
  const scale = viewer.iconRule?.scale ?? ICON_SCALES.bar;
  input.value = String(stepOf(scale));
  showSize(input, percentOf(scale));
}
