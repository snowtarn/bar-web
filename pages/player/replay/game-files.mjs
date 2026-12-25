// The game's files for the page, read without the engine: its asset channel reads on the
// simulation thread, and in a lazy start that waits for the download, stopping the simulation
// per unit picture or sound. So the page reads from the fallback's helper instead
// (fallback-worker.mjs): a stored file comes from OPFS, any other is fetched once and kept.
//
//   fileIndex(sdpFiles, entries) -> Map(lower-case game path -> pool entry)
//   serveGameFiles(port, index, get)      the helper's side: get(entry) -> the File, gzipped or not
//   gameFileReader(port, {concurrency}) -> {read(path, {priority}), readNow(path), stats}
// A read gives a Uint8Array or null. It may ask for the download priority ("low": fetched after what
// the page needs first). readNow waits for no other read: the caller limits its own.

import { poolContent } from "../data/gzip.mjs";

const PAGE_CONCURRENCY = 8; // reads in flight (a selection asks for a hundred)

// The package's paths (any case) to their pool entries (`entries`: by md5).
export function fileIndex(sdpFiles, entries) {
  const index = new Map();
  for (const file of sdpFiles) {
    const entry = entries.get(file.md5);
    if (entry) index.set(file.name.toLowerCase(), entry);
  }
  return index;
}

export function serveGameFiles(port, index, get) {
  port.onmessage = async ({ data: { id, path, priority } }) => {
    const entry = index.get(path.toLowerCase());
    try {
      const bytes = entry
        ? await poolContent(await get(priority ? { ...entry, priority } : entry))
        : null;
      port.postMessage({ id, bytes }, bytes ? [bytes.buffer] : []);
    } catch (error) {
      const missing = error?.reason === "missing"; // load-error.mjs
      port.postMessage({ id, error: `${path}: ${error?.message ?? error}`, missing });
    }
  };
}

export function limiter(limit) {
  let running = 0;
  const waiting = [];
  const next = () => {
    if (running >= limit || waiting.length === 0) return;
    running++;
    const { call, resolve, reject } = waiting.shift();
    call()
      .then(resolve, reject)
      .finally(() => {
        running--;
        next();
      });
  };
  return (call) =>
    new Promise((resolve, reject) => {
      waiting.push({ call, resolve, reject });
      next();
    });
}

// read(path) resolves with the bytes, or null when the game has no such file (a map's, say);
// it rejects when the file cannot be read, with `missing` when the host has none.
export function gameFileReader(port, { concurrency = PAGE_CONCURRENCY } = {}) {
  const pending = new Map(); // id -> {resolve, reject}
  const stats = { files: 0, bytes: 0 };
  let nextId = 0;
  port.onmessage = ({ data: { id, bytes, error, missing } }) => {
    const { resolve, reject } = pending.get(id);
    pending.delete(id);
    if (error) return reject(Object.assign(new Error(error), { missing }));
    if (bytes) {
      stats.files++;
      stats.bytes += bytes.byteLength;
    }
    resolve(bytes);
  };
  const ask = (path, priority) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      port.postMessage(priority ? { id, path, priority } : { id, path });
    });
  const limited = limiter(concurrency);
  return {
    read: (path, { priority } = {}) => limited(() => ask(path, priority)),
    readNow: (path) => ask(path),
    stats,
  };
}
