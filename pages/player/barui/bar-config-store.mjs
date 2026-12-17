// Device storage for BAR's settings: engine config key -> text and the widgets' saved data.
// Knows no key meanings, so callers like ui/icon-size.mjs need neither renderer nor settings window.

import { remember, stored } from "../../shared/settings-store.mjs";

const STORE_KEY = "bar-config";

const empty = () => ({ config: {}, widgetData: null });

export function storedBarConfig(storage) {
  try {
    const kept = JSON.parse(stored(STORE_KEY, storage) ?? "null");
    return { ...empty(), ...kept };
  } catch {
    return empty();
  }
}

export function rememberBarConfig({ config, widgetData }, storage) {
  remember(STORE_KEY, JSON.stringify({ config, widgetData }), storage);
}

export function keepConfigKey(key, text, storage) {
  const kept = storedBarConfig(storage);
  rememberBarConfig({ ...kept, config: { ...kept.config, [key]: text } }, storage);
}
