// The fallback's helper (fallback.mjs), a worker of the simulation worker: holds the content
// cache open (opfs-cache.mjs), prefetches in the background (prefetch.mjs), answers the engine
// thread's blocking calls (sync-bridge.mjs) and the page's game file reads (game-files.mjs).
// Messages (helper.mjs is the other side): {open: {source, limits?, memory?}}, `memory` the files
// where they are held in memory (storage-root.mjs). {first: packs}, maybe long before the run: the
// packs that the engine reads first (first-packs.mjs), fetched from {go: true} on, each answered by {pack: {path, file}}, or by
// {late: path} where it failed and is tried again once there is a run. {serve: {shared, background?,
// later?, concurrency?, gameFiles?: {port, index}, known?, news, resumed?}}, the run: `news` is a port
// to the page, which hears of the downloads there (before, as {news: message} here): the worker
// between is blocked while the engine waits for one. Then pool entries
// ({path, url, md5, crc32, unpackedSize}), for a game that goes on from a snapshot (`resumed`)
// {begin: true} when the background may start, {tidy: true} once the game has
// started (removes the store's leftovers), or {stop: true} -> {stopped}.
// The files the engine may open that are already stored (of `known`, not for a resumed game) and
// each background file once stored are posted as {stored: [{path, file}]}, so that the engine's
// lookup reads them in place instead of asking here, one blocking round trip a file (fallback.mjs).
// {failed: path} for a background file that could not be fetched.

import { CACHE_NAME } from "../../shared/content-store/cache-layout.mjs";
import { noteItemsUsed, trim } from "../../shared/content-store/content-items.mjs";
import { holdInMemory } from "../../shared/content-store/storage-root.mjs";
import { bringFirst } from "./first-packs.mjs";
import { serveGameFiles } from "./game-files.mjs";
import { createLine } from "./line.mjs";
import {
  openCache,
  openContent,
  openStore,
  packFileOf,
  removeLoosePool,
  syncFiles,
} from "./opfs-cache.mjs";
import { progressReports } from "./progress.mjs";
import { createQuietReads } from "./quiet-reads.mjs";
import { keptBytes, missingBytes, withRoom } from "./storage-room.mjs";
import { storeFetch } from "./store-fetch.mjs";
import { storedMembers } from "./stored-members.mjs";
import { serve } from "./sync-bridge.mjs";
import { MODELS_BATCH } from "./warm-up.mjs";

const BACKGROUND_CONCURRENCY = 8;
const note = (line) => postMessage({ note: line });

let page = null; // the port of `news`
const tell = (message) => (page ? page.postMessage(message) : postMessage({ news: message }));

async function openedContent({ source, limits, memory }) {
  if (memory) holdInMemory(memory);
  const dir = await openContent(await openCache(CACHE_NAME));
  const line = createLine({ ...limits, onState: (state) => tell({ line: state }) });
  return { dir, shared: { limits, line, onNote: note, fetchFn: storeFetch(source) } };
}

const backgroundStore = ({ dir, shared }) =>
  openStore(dir, { ...shared, onProgress: progressReports(tell, { batch: MODELS_BATCH }) });

// `go` and `running`: Promises of when they may come and of the run (`serve`). Only a run makes room in a full
// store.
async function firstPacks(content, entries, { go, running }) {
  const { dir, shared } = await content;
  const bring = async (entry) => {
    await go;
    const onProgress = progressReports(tell, { batch: entry.path, awaited: true });
    await syncFiles(dir, [entry], { ...shared, onProgress });
    return packFileOf(dir, entry);
  };
  const again = async (entry) => {
    postMessage({ late: entry.path });
    const { background = [], later = [] } = await running;
    const all = [...entries, ...background, ...later];
    const missing = () => missingBytes(dir, { all, fetched: all }, shared.fetchFn);
    return withRoom(dir, missing, () => bring(entry), { onNote: note });
  };
  const onPack = ({ path }, file) => postMessage({ pack: { path, file } });
  return bringFirst(entries, { bring, again, onPack });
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

function answerer(store, counts, packs, first) {
  return async (entry) => {
    counts.requests++;
    const coming = first?.of(entry.md5);
    if (coming) return coming;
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
  store.prefetch(entries, concurrency, (entry) =>
    onStored(entry).catch(() => postMessage({ failed: entry.path })),
  );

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

async function serveRun(content, packs, run) {
  const { shared, background = [], later = [], concurrency, gameFiles, known = [], resumed } = run;
  const store = await backgroundStore(content);
  const { dir } = content;
  const onStored = storedOne(store, new Map(known.map((e) => [e.md5, e])));
  const reads = createQuietReads();
  const tidy = tidier(dir, () => fetchLater(store, later, reads, onStored));
  const others = known.filter(({ md5 }) => !packs?.has(md5));
  // a resumed game's few first reads would wait for the check
  if (!resumed) store.storedFiles(others).then(postStored, () => {});
  const counts = createCounts();
  const readForPage = reads.counted((entry) => store.get(entry));
  if (gameFiles) serveGameFiles(gameFiles.port, gameFiles.index, readForPage);
  let progress = null;
  const begin = () => {
    progress ??= runBackground(store, background, concurrency ?? BACKGROUND_CONCURRENCY, onStored);
  };
  if (packs) packs.whole.then(begin, begin);
  else if (!resumed) begin();
  const stop = () => {
    postMessage({ stopped: { ...counts, background: progress, ...store.stats() } });
  };
  serve(
    shared,
    (handler) => {
      const asks = { stop, tidy, begin, go: mayCome };
      self.onmessage = ({ data }) => {
        const ask = Object.keys(asks).find((name) => data[name]);
        return ask ? asks[ask]() : handler(data);
      };
    },
    // a resumed game opens few files, so one it asks for comes alone, not with its pack
    answerer(store, counts, packsByFile(resumed ? [] : background), packs),
  );
  postMessage({ ready: true });
}

let content = null;
let packs = null;
let runs;
const running = new Promise((resolve) => {
  runs = resolve;
});
let mayCome;
const go = new Promise((resolve) => {
  mayCome = resolve;
});

const steps = {
  open(options) {
    content = openedContent(options);
  },
  first(entries) {
    packs = firstPacks(content, entries, { go, running });
  },
  go: () => mayCome(),
  async serve(run) {
    page = run.news;
    runs(run);
    await serveRun(await content, await packs, run);
  },
};

self.onmessage = ({ data }) => {
  const [[step, value]] = Object.entries(data);
  return steps[step](value);
};
