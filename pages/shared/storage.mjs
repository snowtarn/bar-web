// This browser's localStorage, or null where it refuses it: a private window or blocked site
// data can make even reading `localStorage` throw.

export function browserStorage(env = globalThis) {
  try {
    return env.localStorage ?? null;
  } catch {
    return null;
  }
}

const PROBE_KEY = "bar-web.probe";

export function storageRefused(storage = browserStorage()) {
  try {
    storage.setItem(PROBE_KEY, "1");
    storage.removeItem(PROBE_KEY);
    return false;
  } catch {
    return true;
  }
}
