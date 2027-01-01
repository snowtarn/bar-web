// Keeps the files a run needs in the origin private file system (OPFS), safely for several tabs
// (and their workers) at once. Each file is downloaded once and reused (docs/engine-port.md).
// - A file is downloaded to tmp/<context>/, checked (download.mjs, verify-file.mjs), then moved
//   to its final name, which is atomic. A file under its name is complete and never changed or
//   removed: a File of it held by another tab (the engine reads lazily) stops being readable
//   when its file is replaced. Pool, package, map and replay paths name their content; a
//   manifest's files are stored under by-stamp/<stamp>/<path>; one without a stamp stays in
//   tmp/<context>/files/<path>.
//   Content nobody uses may be removed (content-items.mjs): sortEntries holds what it is asked
//   for, for this context's life, before it looks.
// - One exclusive Web Lock per file (file-locks.mjs) while it is written. A killed tab frees its
//   locks, and the next context removes its temporary files (sweepDeadContexts).
// - Reading is getFile(), no lock. A synchronous access handle is opened only on a temporary
//   file, in the context that made it.
// - Pool files are kept many to a stored file (pack-store.mjs), written PACK_BYTES at a time.
//   A bundle (data/bundles.mjs) is stored as the pack of its hash.
// Where the browser refuses the file system the files are in memory (storage-root.mjs).
// Runs in a worker: it writes through synchronous access handles.

import { letGo } from "../../../renderer/ts/scene/dist/reader/let-go.js";
import {
  BY_STAMP,
  CONTENT,
  LOOSE_POOL,
  MARK,
  PACKS,
  stampDir,
  TMP,
  USED,
  USES,
  WRITERS_LOCK,
} from "../../shared/content-store/cache-layout.mjs";
import {
  aliveLock,
  holdItems,
  newContextId,
  packItem,
} from "../../shared/content-store/content-items.mjs";
import { BUSY, holdWhileAlive, withLock } from "../../shared/content-store/file-locks.mjs";
import { noteStampsUsed, removeUnusedStamps } from "../../shared/content-store/stamp-cleanup.mjs";
import { storageRoot } from "../../shared/content-store/storage-root.mjs";
import { openSyncAccess } from "../../shared/content-store/sync-access.mjs";
import { poolPath } from "../data/rapid.mjs";
import { downloadFile } from "./download.mjs";
import { limiter } from "./game-files.mjs";
import { createLine } from "./line.mjs";
import { memoryStore } from "./memory-store.mjs";
import { createPackIndex, createPackWriter, packable, storePack } from "./pack-store.mjs";
import { problemWith } from "./verify-file.mjs";

const LEGACY_CACHES = ["bar-web-content"];

// File names contain spaces.
export function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

// After a failure no new item starts; the calls in flight finish, then the first failure is thrown.
export async function forEachLimited(items, limit, fn) {
  let next = 0;
  let failure;
  const lane = async () => {
    while (next < items.length && failure === undefined) {
      try {
        await fn(items[next++]);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failure) throw failure.error;
}

export async function openCache(name) {
  const root = await storageRoot();
  for (const old of LEGACY_CACHES) await root.removeEntry(old, { recursive: true }).catch(() => {});
  return root.getDirectoryHandle(name, { create: true });
}

export const openContent = (cache) => cache.getDirectoryHandle(CONTENT, { create: true });

const names = async (dir) => {
  const found = [];
  for await (const name of dir.keys()) found.push(name);
  return found;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Pool files were once kept one file each under pool/. They are kept in packs now (a loose one
// is not taken as stored), and the old ones are removed a file at a time with a pause between:
// a phone's storage does one operation at a time, and removing thousands at once held a load
// for minutes. Returns how many it removed.
export async function removeLoosePool(content, { pauseMs = 100, wait = sleep } = {}) {
  const pool = await content.getDirectoryHandle(LOOSE_POOL).catch(() => null);
  if (!pool) return 0;
  let removed = 0;
  for (const sub of await names(pool)) {
    const dir = await pool.getDirectoryHandle(sub).catch(() => null);
    for (const name of dir ? await names(dir) : []) {
      await dir.removeEntry(name).catch(() => {});
      removed++;
      await wait(pauseMs);
    }
    await pool.removeEntry(sub, { recursive: true }).catch(() => {});
  }
  await content.removeEntry(LOOSE_POOL, { recursive: true }).catch(() => {});
  return removed;
}

async function parentOf(base, path, create) {
  const parts = path.split("/");
  let current = base;
  for (const part of parts.slice(0, -1)) {
    current = await current.getDirectoryHandle(part, { create });
  }
  return { parent: current, name: parts[parts.length - 1] };
}

async function fileHandle(base, path, create) {
  const { parent, name } = await parentOf(base, path, create);
  return parent.getFileHandle(name, { create });
}

async function removeFile({ base, path }) {
  const { parent, name } = await parentOf(base, path, false);
  await parent.removeEntry(name);
}

const isAbsent = (error) => error?.name === "NotFoundError" || error?.name === "TypeMismatchError";

// --- this context, and the files of contexts that ended ---

let contextPromise;

// Its temporary files are tmp/<id>. It holds a lock for as long as it lives.
function contextId() {
  contextPromise ??= (async () => {
    const id = newContextId();
    await holdWhileAlive(aliveLock(id));
    return id;
  })();
  return contextPromise;
}

async function contextDir(dir) {
  const tmp = await dir.getDirectoryHandle(TMP, { create: true });
  return tmp.getDirectoryHandle(await contextId(), { create: true });
}

// Those whose lock nobody holds. A starting context holds its lock before it makes its directory.
export async function sweepDeadContexts(dir) {
  const own = await contextId();
  const tmp = await dir.getDirectoryHandle(TMP).catch(() => null);
  if (!tmp) return;
  const others = [];
  for await (const name of tmp.keys()) if (name !== own) others.push(name);
  for (const name of others)
    await withLock(aliveLock(name), () => tmp.removeEntry(name, { recursive: true }), {
      ifAvailable: true,
    });
}

// --- the packs ---

const packIndexes = new WeakMap(); // one index per context per cache directory

async function packsOf(dir) {
  if (!packIndexes.has(dir)) packIndexes.set(dir, createPackIndex(dir));
  const index = packIndexes.get(dir);
  await index.refresh();
  return index;
}

// --- where an entry is kept ---

async function place(dir, entry) {
  if (entry.stamp === undefined)
    return { base: await contextDir(dir), path: `files/${entry.path}` };
  if (entry.byStamp)
    return { base: dir, path: `${BY_STAMP}/${stampDir(entry.stamp)}/${entry.path}` };
  return { base: dir, path: entry.path };
}

const lockName = (dir, { path }) => `bar-web-content:file:${dir.name}/${path}`;

// null when there is none (or none marked complete, where files are kept in place).
async function storedSize({ base, path }) {
  try {
    const handle = await fileHandle(base, path, false);
    if (typeof handle.move !== "function") await fileHandle(base, path + MARK, false);
    return (await handle.getFile()).size;
  } catch (error) {
    if (isAbsent(error)) return null;
    throw error;
  }
}

// Files are only stored complete, so a size mismatch means damage since.
const isComplete = (entry, size) =>
  size !== null && size > 0 && (entry.size === undefined || entry.size === size);

// The item (content-items.mjs) of an entry that is not in a pack. Engine files and files without
// a stamp have cleanups of their own.
const loneItem = (entry) =>
  entry.stamp === undefined || entry.byStamp || entry.bundle || packable(entry) ? null : entry.path;

function packIdOf(packs, entry) {
  if (entry.bundle) return entry.bundle.sha256;
  return packable(entry) ? packs.find(entry.md5)?.id : undefined;
}

// Holds the entries' items. A pack removed before it was held is looked for again.
async function heldPacks(dir, entries) {
  await holdItems(dir, entries.map(loneItem).filter(Boolean));
  for (;;) {
    const packs = await packsOf(dir);
    const ids = new Set(entries.map((entry) => packIdOf(packs, entry)).filter(Boolean));
    if (!(await holdItems(dir, [...ids].map(packItem)))) return packs;
  }
}

export async function sortEntries(dir, entries, concurrency = 64) {
  const packs = await heldPacks(dir, entries);
  const packed = (entry) => {
    if (entry.bundle) return packs.has(entry.bundle.sha256) ? entry.size : null;
    return packable(entry) ? (packs.find(entry.md5)?.length ?? null) : null;
  };
  const sizes = entries.map(packed);
  await forEachLimited(
    entries
      .map((entry, i) => ({ entry, i }))
      .filter(({ entry, i }) => sizes[i] === null && !entry.bundle && !packable(entry)),
    concurrency,
    async ({ entry, i }) => {
      sizes[i] = await storedSize(await place(dir, entry));
    },
  );
  const kept = [];
  const missing = [];
  entries.forEach((entry, i) => {
    if (isComplete(entry, sizes[i])) kept.push({ entry, size: sizes[i] });
    else missing.push(entry);
  });
  return { kept, missing };
}

// --- writing one file ---

// Without move() the file is written in place (the lock keeps others off) and marked complete
// by a file beside it, which readers need.
async function opfsStore(dir, at, { full }) {
  const temp = { base: await contextDir(dir), path: encodeURIComponent(at.path) };
  const inPlace = typeof (await fileHandle(temp.base, temp.path, true)).move !== "function";
  if (inPlace) await removeFile(temp);
  const work = inPlace ? at : temp;
  if (inPlace) await removeFile({ base: at.base, path: at.path + MARK }).catch(() => {});
  return {
    async open() {
      const access = await openSyncAccess(await fileHandle(work.base, work.path, true));
      let end = 0;
      let open = true;
      access.truncate(0);
      return {
        write(chunk) {
          const written = access.write(chunk, { at: end });
          end += written;
          if (written < chunk.length)
            throw new DOMException("the browser's storage is full", "QuotaExceededError");
          letGo(chunk);
        },
        finish() {
          access.flush();
          return end;
        },
        close() {
          if (open) access.close();
          open = false;
        },
      };
    },
    async verify(entry, written) {
      const file = await (await fileHandle(work.base, work.path, false)).getFile();
      return problemWith(file, entry, written, { full });
    },
    async publish() {
      if (inPlace) return void (await fileHandle(at.base, at.path + MARK, true));
      const file = await fileHandle(temp.base, temp.path, false);
      const { parent, name } = await parentOf(at.base, at.path, true);
      await file.move(parent, name);
    },
    discard: () => removeFile(work).catch(() => {}),
  };
}

// What its download takes: a pack's compressed size (the browser unpacks it as it comes), its size,
// else the estimate it carries (a pool file's packed size, a map's server answer).
export const expectedBytes = (entry) => entry.packed ?? entry.size ?? entry.estimate ?? 0;

// What it takes on the device.
export const storedBytes = (entry) => entry.size ?? expectedBytes(entry);

// `n` bytes of an entry's content as bytes of its download.
const sentBytes = ({ packed, size }, n) => (packed ? (n * packed) / size : n);

let batches = 0; // numbers each run of syncFiles so that a page can add the runs up

const emptyStats = (files) => ({
  batch: ++batches,
  files,
  plannedFiles: 0, // what this run found missing
  plannedBytes: 0, // some of them estimated, when plannedEstimated
  plannedEstimated: false,
  downloadedFiles: 0,
  downloadedBytes: 0,
  reusedFiles: 0,
  reusedBytes: 0,
  receivedBytes: 0,
  retries: 0,
  lastByteAt: 0,
  finished: false,
});

// BUSY without waiting when another context holds the lock. Once held, a file the other made is reused.
async function fetchOne(entry, run, { wait }) {
  const { dir } = run;
  if (entry.bundle) return fetchBundle(entry, run, { wait });
  if (run.writer && packable(entry)) return fetchPacked(entry, run);
  const at = await place(dir, entry);
  const reused = await withLock(
    lockName(dir, at),
    async () => {
      const size = await storedSize(at);
      if (isComplete(entry, size)) return size;
      await withLock(WRITERS_LOCK, () => download(entry, at, run), { mode: "shared" });
      return null;
    },
    { ifAvailable: !wait },
  );
  return counted(reused, run);
}

// `reused`: the bytes found stored, null for a file downloaded, or BUSY.
function counted(reused, run) {
  const { stats } = run;
  if (reused === BUSY) return BUSY;
  if (reused !== null) {
    stats.reusedFiles++;
    stats.reusedBytes += reused;
  }
  run.onProgress(stats);
  return null;
}

// Two tabs that start at once may both download it: a file is in a pack only once written.
async function fetchPacked(entry, run) {
  const store = memoryStore(run);
  await fetchInto(entry, store, run);
  run.writer.add(entry, store.bytes());
  run.onProgress(run.stats);
  return null;
}

async function fetchBundle(entry, run, { wait }) {
  const { sha256 } = entry.bundle;
  const reused = await withLock(
    lockName(run.dir, { path: packItem(sha256) }),
    async () => {
      if ((await packsOf(run.dir)).has(sha256)) return entry.size;
      await downloadBundle(entry, run);
      return null;
    },
    { ifAvailable: !wait },
  );
  return counted(reused, run);
}

// The stored pack of a bundle's entry, one File for all in it.
export async function packFileOf(dir, entry) {
  await heldPacks(dir, [entry]);
  return (await packsOf(dir)).packFile(entry.bundle.sha256);
}

async function downloadBundle(entry, run) {
  const store = memoryStore(run);
  await fetchInto(entry, store, run);
  const { sha256, members } = entry.bundle;
  const rows = members.map(([md5, offset, length]) => [poolPath(md5), md5, offset, length]);
  await storePack(run.dir, await packsOf(run.dir), sha256, [store.bytes()], rows);
  letGo(store.bytes());
}

async function fetchInto(
  entry,
  store,
  { stats, limits, line, signal, onProgress, onNote, fetchFn },
) {
  const bytes = await downloadFile(entry, store, {
    limits,
    line,
    signal,
    fetchFn,
    onBytes: (n) => {
      const sent = sentBytes(entry, n); // fewer again when a file starts anew
      stats.receivedBytes += sent;
      line?.addBytes(sent);
      stats.lastByteAt = performance.now();
      onProgress(stats);
    },
    onRetry: ({ entry: e, attempt, error }) => {
      stats.retries++;
      onNote(`retry ${attempt} of ${e.path}: ${error.message} (${error.step})`);
    },
  });
  stats.downloadedBytes += bytes;
  stats.downloadedFiles++;
  return bytes;
}

async function download(entry, at, run) {
  const store = await opfsStore(run.dir, at, run);
  try {
    await fetchInto(entry, store, run);
    await store.publish();
  } catch (error) {
    await store.discard();
    throw error;
  }
}

// A size is only for the progress shown: one that does not come in time is not waited for.
const SIZE_MS = 20_000;

async function askedSize(url, fetchFn, sizeMs) {
  try {
    const answer = await fetchFn(url, { method: "HEAD", signal: AbortSignal.timeout(sizeMs) });
    return Number(answer.headers.get("content-length")) || undefined;
  } catch {
    return undefined;
  }
}

export async function withAskedSizes(missing, fetchFn = fetch, { sizeMs = SIZE_MS } = {}) {
  return Promise.all(
    missing.map(async (entry) =>
      entry.askSize && expectedBytes(entry) === 0
        ? { ...entry, estimate: await askedSize(entry.url, fetchFn, sizeMs) }
        : entry,
    ),
  );
}

function plan(stats, kept, missing) {
  stats.reusedFiles = kept.length;
  stats.reusedBytes = kept.reduce((n, { entry, size }) => n + (entry.counted ? 0 : size), 0);
  stats.plannedFiles = missing.length;
  stats.plannedBytes = missing.reduce((n, entry) => n + expectedBytes(entry), 0);
  stats.plannedEstimated = missing.some((entry) => entry.size === undefined);
}

// Thousands of small files are bound by the round trip, not bandwidth.
export const DEFAULT_CONCURRENCY = 48;
// Large files are bound by bandwidth: more at once only leave more of them half there when the
// line breaks or the page is closed.
const LARGE_BYTES = 2 ** 20;
export const LARGE_AT_ONCE = 4;

// Entries: {path, url, size?, stamp?, md5?, byStamp?, counted?} (`counted`: its bytes are in an
// earlier call's numbers). onPhase("verify-files" | "download").
// A file that cannot be downloaded ends the call with a LoadError (download.mjs) and stops the
// others; the finished ones stay. So does `signal`.
export async function syncFiles(
  dir,
  entries,
  {
    concurrency = DEFAULT_CONCURRENCY,
    onProgress = () => {},
    onNote = () => {},
    onPhase = () => {},
    limits,
    line = createLine(limits),
    full = false,
    fetchFn = fetch,
    signal,
  } = {},
) {
  const started = performance.now();
  const stats = emptyStats(entries.length);
  const writer = createPackWriter(dir, await packsOf(dir), { onNote });
  const run = { dir, stats, limits, line, full, onProgress, onNote, fetchFn, writer };
  await sweepDeadContexts(dir);
  await keepStamps(dir, entries, onNote);
  onPhase("verify-files");
  const sorted = await sortEntries(dir, entries);
  const missing = await withAskedSizes(sorted.missing, fetchFn);
  plan(stats, sorted.kept, missing);
  onNote(`${stats.reusedFiles} files already stored, ${missing.length} to download`);
  onPhase("download");
  onProgress(stats); // the plan, before the first byte
  try {
    await downloadAll(missing, run, { concurrency, signal });
  } finally {
    await writer.flush(); // also the files downloaded before a failure
  }
  stats.finished = true;
  onProgress(stats);
  return { ...stats, seconds: (performance.now() - started) / 1000 };
}

async function downloadAll(missing, run, { concurrency, signal }) {
  signal?.throwIfAborted();
  const stop = new AbortController();
  signal?.addEventListener("abort", () => stop.abort(), { signal: stop.signal });
  const large = limiter(LARGE_AT_ONCE);
  const fetchOrStop = (entry, options) => {
    const start = () => fetchOne(entry, { ...run, signal: stop.signal }, options);
    return (expectedBytes(entry) < LARGE_BYTES ? start() : large(start)).catch((error) => {
      stop.abort();
      throw error;
    });
  };
  const taken = [];
  await forEachLimited(missing, concurrency, async (entry) => {
    if ((await fetchOrStop(entry, { wait: false })) === BUSY) taken.push(entry);
  });
  if (taken.length === 0) return;
  run.onNote(`${taken.length} files are being downloaded by another tab; waiting for them`);
  await forEachLimited(taken, concurrency, (entry) => fetchOrStop(entry, { wait: true }));
}

// (stamp-cleanup.mjs)
async function keepStamps(dir, entries, onNote) {
  const stamps = new Set(
    entries.filter((e) => e.byStamp && e.stamp !== undefined).map((e) => stampDir(e.stamp)),
  );
  if (stamps.size === 0) return;
  // under the lock a clearing holds alone (stored-files.mjs): it is over before the files are looked for
  await withLock(WRITERS_LOCK, () => noteStampsUsed(dir, stamps), { mode: "shared" });
  const removed = await removeUnusedStamps(dir);
  if (removed > 0) onNote(`${removed} files of engine versions not used for a while removed`);
}

// get(entry) resolves with the File, downloaded once (waiting for another tab that has it); a
// failed download is retried on the next ask. prefetch(entries, concurrency) goes in order and
// calls onEach(entry) as each is stored or failed; what get() asks for meanwhile starts first.
// `onProgress(stats)` tells of the prefetched files. What get() downloads besides is in
// stats.asideBytes: it is no part of the plan, but shows that the line gives.
// How long the store waits after the last downloaded pool file before it writes a pack.
const IDLE_FLUSH_MS = 2000;

export async function openStore(
  dir,
  {
    limits,
    line = createLine(limits),
    onNote = () => {},
    onProgress = () => {},
    fetchFn = fetch,
  } = {},
) {
  await sweepDeadContexts(dir);
  const stats = emptyStats(0);
  const aside = emptyStats(0);
  const planned = new Set(); // the paths prefetched
  const tell = () => onProgress({ ...stats, asideBytes: aside.receivedBytes });
  const writer = idleFlushed(createPackWriter(dir, await packsOf(dir), { onNote }));
  const run = {
    dir,
    stats,
    limits,
    line,
    full: false,
    onProgress: tell,
    onNote,
    fetchFn,
    writer,
  };
  const asked = new Map(); // path -> Promise<File>
  const load = async (entry) => {
    const [kept] = (await sortEntries(dir, [entry])).kept;
    const own = planned.has(entry.path) ? run : { ...run, stats: aside };
    if (!kept) await fetchOne(entry, own, { wait: true });
    const [file] = await openCached(dir, [entry], { writer });
    return file;
  };
  const get = (entry) => {
    if (!asked.has(entry.path)) {
      const file = load(entry);
      asked.set(entry.path, file);
      file.catch(() => asked.delete(entry.path));
    }
    return asked.get(entry.path);
  };
  const quietly = (entry) => (asked.has(entry.path) ? null : get(entry).catch(() => {}));
  return {
    get,
    asked: (entry) => asked.has(entry.path),
    prefetch: async (entries, concurrency, onEach = () => {}) => {
      for (const { path } of entries) planned.add(path);
      plan(stats, [], entries);
      tell();
      await forEachLimited(entries, concurrency, async (entry) => {
        await quietly(entry);
        onEach(entry);
      });
      stats.finished = true;
      tell();
      await writer.flush();
    },
    // The ones of `entries` already stored, with their files; nothing is downloaded.
    storedFiles: async (entries) => {
      const pending = (entry) => packable(entry) && writer.pending(entry.md5);
      const sorted = await sortEntries(dir, entries);
      const kept = [...sorted.kept.map(({ entry }) => entry), ...sorted.missing.filter(pending)];
      const files = await openCached(dir, kept, { writer });
      return kept.map((entry, i) => ({ path: entry.path, file: files[i] }));
    },
    stats: () => ({
      downloadedFiles: stats.downloadedFiles + aside.downloadedFiles,
      downloadedBytes: stats.downloadedBytes + aside.downloadedBytes,
    }),
  };
}

function idleFlushed(writer) {
  let timer;
  return {
    ...writer,
    add(entry, bytes) {
      writer.add(entry, bytes);
      clearTimeout(timer);
      timer = setTimeout(writer.flush, IDLE_FLUSH_MS);
    },
    flush() {
      clearTimeout(timer);
      return writer.flush();
    },
  };
}

// Found by listing; syncFiles checks them again when asked for. The pool files kept loose are
// not walked: they are no longer taken as stored, and thousands of them took seconds on phones.
export async function storedPaths(dir) {
  const found = new Set();
  const walk = async (at, prefix) => {
    for await (const [name, handle] of at.entries()) {
      if (handle.kind === "directory") {
        if (prefix !== "" || ![TMP, BY_STAMP, USES, USED, PACKS, LOOSE_POOL].includes(name))
          await walk(handle, `${prefix}${name}/`);
      } else found.add(`${prefix}${name}`);
    }
  };
  await walk(dir, "");
  const marked = [...found].some((p) => p.endsWith(MARK));
  const single = [...found].filter((p) => !p.endsWith(MARK) && (!marked || found.has(p + MARK)));
  return new Set([...single, ...(await packsOf(dir)).paths()]);
}

export async function openFiles(dir, entries, concurrency = 64) {
  return openAt(
    entries.map((entry) => ({ base: dir, path: entry.path })),
    concurrency,
  );
}

// A pool file comes from its pack, or from `writer`'s memory before the pack is written. `parts`: as
// the engine's mounts need it (pack-store.mjs memberPart), not as a File.
export async function openCached(dir, entries, { concurrency = 64, writer, parts = false } = {}) {
  const packs = await packsOf(dir);
  const open = async (entry) => {
    const name = entry.path.split("/").pop();
    if (entry.bundle)
      return packs.file({ id: entry.bundle.sha256, offset: 0, length: entry.size }, name);
    const pending = packable(entry) && writer?.pending(entry.md5);
    if (pending) return new File([pending], name);
    const member = packable(entry) && packs.find(entry.md5);
    if (member) return parts ? packs.part(member) : packs.file(member, name);
    const at = await place(dir, entry);
    return (await fileHandle(at.base, at.path, false)).getFile();
  };
  const files = new Array(entries.length);
  await forEachLimited(
    entries.map((entry, i) => ({ entry, i })),
    concurrency,
    async ({ entry, i }) => {
      files[i] = await open(entry);
    },
  );
  return files;
}

async function openAt(places, concurrency) {
  const files = new Array(places.length);
  await forEachLimited(
    places.map((at, i) => ({ at, i })),
    concurrency,
    async ({ at, i }) => {
      files[i] = await (await fileHandle(at.base, at.path, false)).getFile();
    },
  );
  return files;
}
