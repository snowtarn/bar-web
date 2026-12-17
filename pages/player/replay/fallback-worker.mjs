// The fallback's helper (fallback.mjs), a worker of the simulation worker: holds the content
// cache open (opfs-cache.mjs), prefetches in the background (prefetch.mjs), answers the engine
// thread's blocking calls (sync-bridge.mjs) and the page's game file reads (game-files.mjs).
// First message: {shared, limits?, background?, concurrency?, gameFiles?: {port, index}, source?}.
// Then pool entries ({path, url, md5, crc32, unpackedSize}), or {stop: true} -> {stopped}.

import { serveGameFiles } from "./game-files.mjs";
import { CACHE_NAME, openCache, openStore } from "./opfs-cache.mjs";
import { storeFetch } from "./store-fetch.mjs";
import { serve } from "./sync-bridge.mjs";

const BACKGROUND_CONCURRENCY = 8;
const note = (line) => postMessage({ note: line });

async function contentStore(limits, source) {
  const dir = await (await openCache(CACHE_NAME)).getDirectoryHandle("content", { create: true });
  return openStore(dir, { limits, onNote: note, fetchFn: storeFetch(source) });
}

function createCounts() {
  return { requests: 0, startedForEngine: 0 };
}

function answerer(store, counts) {
  return async (entry) => {
    counts.requests++;
    if (!store.asked(entry)) counts.startedForEngine++;
    return new Uint8Array(await (await store.get(entry)).arrayBuffer());
  };
}

function runBackground(store, entries, concurrency) {
  const started = performance.now();
  const summary = { files: entries.length, done: false, seconds: null };
  store.prefetch(entries, concurrency).then(() => {
    summary.done = true;
    summary.seconds = (performance.now() - started) / 1000;
  });
  return summary;
}

self.onmessage = async ({ data }) => {
  const { shared, limits, background = [], concurrency, gameFiles, source } = data;
  self.onmessage = null;
  const store = await contentStore(limits, source);
  const counts = createCounts();
  if (gameFiles) serveGameFiles(gameFiles.port, gameFiles.index, (entry) => store.get(entry));
  const progress = runBackground(store, background, concurrency ?? BACKGROUND_CONCURRENCY);
  const stop = () => {
    postMessage({ stopped: { ...counts, background: progress, ...store.stats() } });
  };
  serve(
    shared,
    (handler) => {
      self.onmessage = ({ data }) => (data.stop ? stop() : handler(data));
    },
    answerer(store, counts),
  );
  postMessage({ ready: true });
};
