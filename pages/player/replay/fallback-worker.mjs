// The fallback's helper (fallback.mjs), a worker of the simulation worker: holds the content
// cache open (opfs-cache.mjs), prefetches in the background (prefetch.mjs), answers the engine
// thread's blocking calls (sync-bridge.mjs) and the page's game file reads (game-files.mjs).
// First message: {shared, limits?, background?, later?, concurrency?, gameFiles?: {port, index},
// source?, known?, memory?, news?}, `memory` the files where they are held in memory
// (storage-root.mjs), `news` a port to the page, which hears of the downloads there: the worker
// between is blocked while the engine waits for one. Then pool entries
// ({path, url, md5, crc32, unpackedSize}), {tidy: true} once the game has
// started (removes the store's leftovers), or {stop: true} -> {stopped}.
// The files the engine may open that are already stored (of `known`) and each background file
// once stored are posted as {stored: [{path, file}]}, so that the engine's lookup reads them in
// place instead of asking here, one blocking round trip a file (fallback.mjs).

import { CACHE_NAME } from "../../shared/content-store/cache-layout.mjs";
import { noteItemsUsed, trim } from "../../shared/content-store/content-items.mjs";
import { holdInMemory } from "../../shared/content-store/storage-root.mjs";
import { serveGameFiles } from "./game-files.mjs";
import { createLine } from "./line.mjs";
import { openCache, openContent, openStore, removeLoosePool } from "./opfs-cache.mjs";
import { progressReports } from "./progress.mjs";
import { createQuietReads } from "./quiet-reads.mjs";
import { keptBytes } from "./storage-room.mjs";
import { storeFetch } from "./store-fetch.mjs";
import { storedMembers } from "./stored-members.mjs";
import { serve } from "./sync-bridge.mjs";
import { MODELS_BATCH } from "./warm-up.mjs";

const BACKGROUND_CONCURRENCY = 8;
const note = (line) => postMessage({ note: line });

async function contentStore(limits, source, news) {
  const dir = await openContent(await openCache(CACHE_NAME));
  const tell = (message) => news?.postMessage(message);
  const store = await openStore(dir, {
    limits,
    line: createLine({ ...limits, onState: (line) => tell({ line }) }),
    onNote: note,
    onProgress: progressReports(tell, { batch: MODELS_BATCH }),
    fetchFn: storeFetch(source),
  });
  return { dir, store };
}

async function tidyStore(dir) {
  await removeLoosePool(dir);
  await noteItemsUsed(dir);
  const removed = await trim(dir, await keptBytes());
  if (removed > 0) note(`${Math.round(removed / 1e6)} MB of content not used lately removed`);
}

// Once, when the game has started: the loose pool files of before packs (opfs-cache.mjs) go, and
// the content used longest ago when the store has grown past what it keeps. Then the packs left for
// later come (start-packs.mjs).
function tidier(dir, fetchLater) {
  let started = false;
  return () => {
    if (started) return;
    started = true;
    tidyStore(dir)
      .catch(() => {})
      .then(fetchLater)
      .catch(() => {});
  };
}

function createCounts() {
  return { requests: 0, startedForEngine: 0 };
}

// md5 -> the pack or bundle of the background that brings the file. The engine opens nearly all of
// them, so for one it opens early its pack is fetched next, not the file alone and then again.
const packsByFile = (background) =>
  new Map(background.flatMap((pack) => (pack.bundle?.members ?? []).map(([md5]) => [md5, pack])));

function answerer(store, counts, packs) {
  return async (entry) => {
    counts.requests++;
    if (!store.asked(entry)) counts.startedForEngine++;
    const pack = packs.get(entry.md5);
    if (pack) await store.get(pack).catch(() => {});
    return new Uint8Array(await (await store.get(entry)).arrayBuffer());
  };
}

const postStored = (stored) => postMessage({ stored });

// What a stored background entry makes readable: its file, or for a bundle the files in it the
// engine may open (`known`, by md5). A failed one is left to the engine's ask.
const storedOne = (store, known) => async (entry) => {
  if (!entry.bundle) return postStored([{ path: entry.path, file: await store.get(entry) }]);
  postStored(await store.storedFiles(storedMembers(entry, known)));
};

const prefetch = (store, entries, concurrency, onStored) =>
  store.prefetch(entries, concurrency, (entry) => onStored(entry).catch(() => {}));

// One after the other beside a running game, and none while the page reads its models and textures.
async function fetchLater(store, entries, reads, onStored) {
  for (const entry of entries) {
    await reads.quiet();
    await prefetch(store, [entry], 1, onStored);
  }
}

function runBackground(store, entries, concurrency, onStored) {
  const started = performance.now();
  const summary = { files: entries.length, done: false, seconds: null };
  prefetch(store, entries, concurrency, onStored).then(() => {
    summary.done = true;
    summary.seconds = (performance.now() - started) / 1000;
  });
  return summary;
}

self.onmessage = async ({ data }) => {
  const { shared, limits, background = [], later = [], concurrency } = data;
  const { gameFiles, source, known = [] } = data;
  self.onmessage = null;
  if (data.memory) holdInMemory(data.memory);
  const { dir, store } = await contentStore(limits, source, data.news);
  const onStored = storedOne(store, new Map(known.map((e) => [e.md5, e])));
  const reads = createQuietReads();
  const tidy = tidier(dir, () => fetchLater(store, later, reads, onStored));
  store.storedFiles(known).then(postStored, () => {});
  const counts = createCounts();
  const readForPage = reads.counted((entry) => store.get(entry));
  if (gameFiles) serveGameFiles(gameFiles.port, gameFiles.index, readForPage);
  const progress = runBackground(
    store,
    background,
    concurrency ?? BACKGROUND_CONCURRENCY,
    onStored,
  );
  const stop = () => {
    postMessage({ stopped: { ...counts, background: progress, ...store.stats() } });
  };
  serve(
    shared,
    (handler) => {
      self.onmessage = ({ data }) => (data.stop ? stop() : data.tidy ? tidy() : handler(data));
    },
    answerer(store, counts, packsByFile(background)),
  );
  postMessage({ ready: true });
};
