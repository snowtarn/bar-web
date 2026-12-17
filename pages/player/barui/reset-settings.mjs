// A "Reset to defaults" option in BAR's settings window: it raises the config key BarWebReset and
// the page forgets ranges, volumes and saved BAR settings. The running engine config stays.

import { remember } from "../../shared/settings-store.mjs";
import { resetInputSettings } from "../features/input-settings.mjs";
import { optionWidgetText } from "./option-widget.mjs";

export const RESET_KEY = "BarWebReset";
export const RESET_WIDGET_FILE = "web_reset.lua";
export const RESET_WIDGET_PATH = `LuaUI/Widgets/${RESET_WIDGET_FILE}`;

const KEPT_KEYS = ["bar-config"];

// The switch raises the key and turns itself off again at once.
export function resetWidgetText() {
  const key = JSON.stringify(RESET_KEY);
  return optionWidgetText({
    option: {
      id: "barweb_reset",
      name: "Reset settings to defaults",
      type: "bool",
      value: false,
      description:
        "Forget this browser's remembered settings (ranges, volumes, BAR's settings) and use the defaults",
    },
    info: {
      name: "Reset page settings",
      desc: "The page's reset button, in BAR's settings window",
    },
    state: "local pressed = false",
    onchange: `  if value then
    pressed = true
    Spring.SetConfigInt(${key}, Spring.GetConfigInt(${key}, 0) + 1)
  end`,
    stale: `  local was = pressed
  pressed = false
  return was`,
  });
}

export const resetWidgetFile = () => ({ path: RESET_WIDGET_PATH, text: resetWidgetText() });

export function resetPageSettings({ ranges, sound, storage }) {
  ranges.reset();
  resetInputSettings();
  sound.reset();
  for (const key of KEPT_KEYS) remember(key, null, storage);
}
