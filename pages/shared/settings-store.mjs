// Settings remembered per device, and the rule every setting follows: the address's parameter
// first, else the remembered choice, else automatic.

import { browserStorage } from "./storage.mjs";

const PREFIX = "bar-web.";

export function stored(key, storage = browserStorage()) {
  try {
    return storage?.getItem(PREFIX + key) ?? null;
  } catch {
    return null;
  }
}

export function remember(key, value, storage = browserStorage()) {
  try {
    if (value === null) storage?.removeItem(PREFIX + key);
    else storage?.setItem(PREFIX + key, String(value));
  } catch {
    // not kept: the choice lasts as long as the page
  }
}

// A value not in `allowed` counts as absent.
export function settingValue(params, { name, key = name, allowed, fallback }, storage) {
  const fromAddress = params.get(name);
  if (allowed.includes(fromAddress)) return fromAddress;
  const kept = stored(key, storage);
  return allowed.includes(kept) ? kept : fallback;
}
