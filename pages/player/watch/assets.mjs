// Reads the game's and map's files by content hash from the content store, as the recording's
// assets.json lists them: gzipped, unpacked in the page. fallbacks: other stores asked on a 404
// (shared/data-sources.mjs). Large unit textures also have previews (renderer/ts/assets
// previews.ts), read by previewReader. A fetch is told the file's `size` (link-gate.mjs).

import { previewUrl } from "../../../renderer/ts/assets/dist/index.js";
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

// About what a preview takes at most (its bytes are not listed), for the link gate.
const PREVIEW_BYTES = 175_000;

// A unit whose file failed once would stay a box, or plain in its team's colour, until the page is
// loaded anew: a file is read again after these waits, unless the host says it has none.
const WAITS_MS = [1000, 4000, 15_000];
const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function patiently(read, sleep) {
  for (const wait of WAITS_MS) {
    try {
      return await read();
    } catch (error) {
      if (error.status >= 400 && error.status < 500) throw error;
    }
    await sleep(wait);
  }
  return read();
}

const folderOf = (base) =>
  new URL(base.endsWith("/") ? base : `${base}/`, globalThis.location?.href).href;

export function assetReader(
  list,
  base,
  { groups, fetchFn = fetch, fallbacks = [], sleep = sleepFor } = {},
) {
  const index = assetIndex(list, groups ?? ["models", "interface", "map"]);
  const root = folderOf(base);
  const get = fallbackFetch(root, fallbacks, fetchFn);
  const stats = { requests: 0, storedBytes: 0, misses: 0 };
  const readOnce = async (path, entry) => {
    const response = await get(new URL(entry.url, root).href, { size: entry.bytes });
    if (response.ok) return gunzip(response);
    const { status } = response;
    throw Object.assign(new Error(`${path} (${entry.url}): HTTP ${status}`), { status });
  };
  const read = async (path) => {
    const entry = index.get(path.toLowerCase());
    if (!entry) {
      stats.misses++;
      return null;
    }
    stats.requests++;
    stats.storedBytes += entry.bytes;
    return patiently(() => readOnce(path, entry), sleep);
  };
  return { read, stats, index };
}

// The previews of the textures `list` names (the recording's own list, not one pointed at phone
// variants): read(path) gives a preview's bytes, or null without one (no request) or when it
// cannot be fetched (the texture itself is read then).
export function previewReader(list, base, { fetchFn = fetch, fallbacks = [] } = {}) {
  const index = assetIndex(list, ["models"]);
  const root = folderOf(base);
  const get = fallbackFetch(root, fallbacks, fetchFn);
  const stats = { requests: 0, failed: 0 };
  const read = async (path) => {
    const entry = index.get(path.toLowerCase());
    const url = entry && previewUrl(entry);
    if (!url) return null;
    stats.requests++;
    const response = await get(new URL(url, root).href, { size: PREVIEW_BYTES }).catch(() => null);
    if (response?.ok) return gunzip(response);
    stats.failed++;
    return null;
  };
  return { read, stats };
}
