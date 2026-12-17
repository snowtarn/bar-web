// The request-enhancement stub: requests stay in localStorage in the shape a later
// `POST /api/enhance` would carry. Nothing is sent.

export const STORAGE_KEY = "bar-web.enhance-requests";

function load(storage) {
  try {
    const list = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function enhanceRequests(storage) {
  return {
    list: () => load(storage),
    // Returns false when the request could not be kept.
    add({ id, link }, at = new Date()) {
      const list = load(storage);
      if (!list.some((r) => r.id === id)) list.push({ id, link, at: at.toISOString() });
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(list));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function requestStates(requests, entries) {
  return requests.map((r) => ({
    ...r,
    entry: entries.find((e) => e.id === r.id && e.enhanced) ?? null,
  }));
}
