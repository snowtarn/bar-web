// Remembers BAR's settings across runs: springsettings.cfg and the widgets' LuaUI/Config/BYAR.lua.
// The worker reports changes, the page stores them, the next run starts from them.

import { rememberBarConfig, storedBarConfig } from "./bar-config-store.mjs";
import { WIDGET_DATA_PATH } from "./config-file.mjs";
import {
  applyConfig,
  applyWidgetData,
  BAR_DEFAULTS,
  MAPPED_KEYS,
  rangeWidgetFiles,
  seedConfig,
} from "./option-settings.mjs";
import { OVERLAY_KEY, overlayWidgetFile } from "./overlay-setting.mjs";
import { resetWidgetFile } from "./reset-settings.mjs";

export { storedBarConfig };

// Skips keys the page stores itself (option-settings.mjs).
export function keepBarConfig(change, storage) {
  const kept = storedBarConfig(storage);
  const config = { ...kept.config };
  for (const [key, text] of Object.entries(change.config ?? {})) {
    if (!MAPPED_KEYS.has(key)) config[key] = text;
  }
  const widgetData = change.widgetData ?? kept.widgetData;
  rememberBarConfig({ config, widgetData }, storage);
}

export function widgetDataFiles({ widgetData }) {
  return widgetData ? [{ path: WIDGET_DATA_PATH, text: widgetData }] : [];
}

// Precedence: page seed over kept settings over `defaults` (such as the quality preset).
export function startOfBarConfig(storage, seed = seedConfig(), defaults = {}) {
  const kept = storedBarConfig(storage);
  const config = { ...BAR_DEFAULTS, ...defaults, ...kept.config, ...seed };
  return { config, widgetData: kept.widgetData, files: startFiles(config, kept) };
}

function startFiles(config, kept) {
  return [
    ...widgetDataFiles(kept),
    ...rangeWidgetFiles(config),
    overlayWidgetFile(config[OVERLAY_KEY] === "1"),
    resetWidgetFile(),
  ];
}

// Applies the kept settings to `target`, returns the handler for the worker's changes.
export function watchBarConfig({ target, start, storage }) {
  const kept = storedBarConfig(storage);
  applyConfig(kept.config, {}, target);
  applyWidgetData(kept.widgetData, target);
  let config = { ...start.config };
  let data = kept.widgetData ?? "";
  return (change) => {
    keepBarConfig(change, storage);
    const previous = config;
    config = { ...config, ...change.config };
    applyConfig(config, previous, target);
    if (change.widgetData) applyWidgetData(change.widgetData, target, data);
    data = change.widgetData ?? data;
  };
}
