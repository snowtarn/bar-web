// This browser's localStorage and sessionStorage. A private window or blocked site data can make
// even reading `localStorage` throw, so nothing else touches them.

function storageOf(env, name) {
  try {
    return env[name] ?? null;
  } catch {
    return null;
  }
}

// null where the browser refuses it.
export const browserStorage = (env = globalThis) => storageOf(env, "localStorage");
export const browserTabStorage = (env = globalThis) => storageOf(env, "sessionStorage");

function memoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

const inMemory = { local: memoryStorage(), tab: memoryStorage() };

// For callers that need somewhere to write: where refused, a storage that lasts as long as the page.
export const pageStorage = (env = globalThis) => browserStorage(env) ?? inMemory.local;
export const tabStorage = (env = globalThis) => browserTabStorage(env) ?? inMemory.tab;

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
