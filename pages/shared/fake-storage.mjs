// An in-memory stand-in for localStorage, for tests: `entries` kept from the start, `items` the
// Map behind it.
export function memoryStorage(entries = {}) {
  const items = new Map(Object.entries(entries));
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
}

// For one test, both of the browser's storages throw when touched, as with blocked site data.
export function refuseStorage(t, env = globalThis) {
  for (const name of ["localStorage", "sessionStorage"]) {
    const kept = Object.getOwnPropertyDescriptor(env, name);
    const get = () => {
      throw new Error("SecurityError");
    };
    Object.defineProperty(env, name, { configurable: true, get });
    t.after(() => {
      delete env[name];
      if (kept) Object.defineProperty(env, name, kept);
    });
  }
  return env;
}
