// A "Show frame rate and times" switch in BAR's settings window for skirmish/frame-info.mjs.
// Both sides sync through the config key BarWebOverlay, 1 or 0.

import { stored } from "../../shared/settings-store.mjs";
import { optionWidgetText } from "./option-widget.mjs";

export const OVERLAY_KEY = "BarWebOverlay";
export const OVERLAY_WIDGET_FILE = "web_overlay.lua";
export const OVERLAY_WIDGET_PATH = `LuaUI/Widgets/${OVERLAY_WIDGET_FILE}`;

// The address's overlay=1 or 0 wins over this device's choice.
export function overlayStart(params, storage) {
  const asked = { 1: true, 0: false }[params.get("overlay")];
  return asked ?? stored("overlay", storage) === "on";
}

export function overlayWidgetText(on) {
  const key = JSON.stringify(OVERLAY_KEY);
  return optionWidgetText({
    option: {
      id: "barweb_overlay",
      name: "Show frame rate and times",
      type: "bool",
      value: on,
      description:
        "The page's frame rate, frame time and units drawn, at the bottom right (Ctrl+Shift+F)",
    },
    info: {
      name: "Page frame information",
      desc: "The page's frame rate switch, in BAR's settings window",
    },
    state: `local shown = ${on}

local function wanted()
  return Spring.GetConfigInt(${key}, ${on ? 1 : 0}) == 1
end`,
    onchange: `  shown = value and true or false
  Spring.SetConfigInt(${key}, value and 1 or 0)`,
    stale: `  if shown == wanted() then
    return false
  end
  shown = wanted()
  OPTION.value = shown
  return true`,
  });
}

export const overlayWidgetFile = (on) => ({
  path: OVERLAY_WIDGET_PATH,
  text: overlayWidgetText(on),
});
