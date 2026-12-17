// An in-memory stand-in for localStorage, for tests: `entries` kept from the start, `items` the
// Map behind it.
export function memoryStorage(entries = {}) {
  const items = new Map(Object.entries(entries));
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
}
