// The site's data sources (site.json's data, then fallbackData): a file is asked of the next
// source's content store only when the one before answers 404. Any other answer, an error
// included, stands, so a source that fails is not hidden by another.

const NOT_FOUND = 404;

const withoutSlash = (base) => base.replace(/\/$/, "");

export const otherSources = (site) => (Array.isArray(site?.fallbackData) ? site.fallbackData : []);

export const contentFallbacks = (site) =>
  otherSources(site).map((data) => new URL("content/", data).href);

/** Addresses outside `base` are fetched as they are. */
export function fallbackFetch(base, fallbacks = [], fetchFn = fetch) {
  if (fallbacks.length === 0) return fetchFn;
  const prefix = `${withoutSlash(base)}/`;
  const others = fallbacks.map((other) => `${withoutSlash(other)}/`);
  return async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    let answer = await fetchFn(input, init);
    if (!url.startsWith(prefix)) return answer;
    for (const other of others) {
      if (answer.status !== NOT_FOUND) return answer;
      await answer.body?.cancel();
      answer = await fetchFn(other + url.slice(prefix.length), init);
    }
    return answer;
  };
}

export const sourceFetch = (source, fetchFn = fetch) =>
  source?.kind === "http" ? fallbackFetch(source.base, source.fallbacks, fetchFn) : fetchFn;

// The content stores in the order to ask them for a recording's files (`rec`: its folder): the
// store of the data source that holds it first, then the others in the site's order.
export function storesFor(rec, stores) {
  const holds = (store) => rec.startsWith(new URL("../", store).href);
  return [...stores.filter(holds), ...stores.filter((store) => !holds(store))];
}
