// Reads the game's and map's files by content hash from the content store, as the recording's
// assets.json lists them: gzipped, unpacked in the page. fallbacks: other stores asked on a 404
// (shared/data-sources.mjs).

import { fallbackFetch } from "../../shared/data-sources.mjs";
import { gunzipStream } from "../data/gzip.mjs";

export function assetIndex(list, groups) {
  const wanted = new Set(groups);
  return new Map(list.files.filter((f) => wanted.has(f.group)).map((f) => [f.path, f]));
}

// Content-Encoding: gzip is unpacked by the browser as it arrives (one array, not one per piece).
async function gunzip(response) {
  if (response.headers.get("content-encoding")) return new Uint8Array(await response.arrayBuffer());
  return gunzipStream(response.body);
}

export function assetReader(list, base, { groups, fetchFn = fetch, fallbacks = [] } = {}) {
  const index = assetIndex(list, groups ?? ["models", "interface", "map"]);
  const root = new URL(base.endsWith("/") ? base : `${base}/`, globalThis.location?.href).href;
  const get = fallbackFetch(root, fallbacks, fetchFn);
  const stats = { requests: 0, storedBytes: 0, misses: 0 };
  const read = async (path) => {
    const entry = index.get(path.toLowerCase());
    if (!entry) {
      stats.misses++;
      return null;
    }
    stats.requests++;
    stats.storedBytes += entry.bytes;
    const response = await get(new URL(entry.url, root).href);
    if (!response.ok) throw new Error(`${path} (${entry.url}): HTTP ${response.status}`);
    return gunzip(response);
  };
  return { read, stats, index };
}
