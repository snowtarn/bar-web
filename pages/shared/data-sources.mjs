// The site's data sources (site.json's data, then fallbackData): a file is asked of the next
// source's content store only when the one before answers 404. Any other answer, an error
// included, stands, so a source that fails is not hidden by another.

import { LIVE_CONTENT } from "./online-use.mjs";

const NOT_FOUND = 404;

const withoutSlash = (base) => base.replace(/\/$/, "");

export const otherSources = (site) => (Array.isArray(site?.fallbackData) ? site.fallbackData : []);

export const contentFallbacks = (site) =>
  otherSources(site).map((data) => new URL("content/", data).href);

// Packs and smaller copies of textures are made for the site's stores: BAR's live store has none.
const MADE_FOR_SITE = /^(packs|preview)\//;
const isLive = (base) => withoutSlash(base) === withoutSlash(LIVE_CONTENT);

/** Addresses outside `base` are fetched as they are. */
export function fallbackFetch(base, fallbacks = [], fetchFn = fetch) {
  if (fallbacks.length === 0) return fetchFn;
  const [first, ...others] = [base, ...fallbacks].map((store) => `${withoutSlash(store)}/`);
  const storesOf = (path) =>
    isLive(base) && MADE_FOR_SITE.test(path) ? others : [first, ...others];
  return async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(first)) return fetchFn(input, init);
    const path = url.slice(first.length);
    let answer;
    for (const store of storesOf(path)) {
      await answer?.body?.cancel();
      answer = await fetchFn(store === first ? input : store + path, init);
      if (answer.status !== NOT_FOUND) break;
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
