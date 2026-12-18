// Fetch on open: WORKERFS answers ENOENT for names not given at the mount, so its lookup is
// hooked to fetch a missing pool file first, blocking only the thread that serves the
// engine's call (sync-bridge.mjs). The viewer's renderer reads go through the same hook.

const ENOENT = 44;
const FILE_MODE = 0o100777; // S_IFREG | rwx for all, as WORKERFS makes its files
const DIR_MODE = 0o040777;
const POOL = "/content/pool";
const HEX2 = /^[0-9a-f]{2}$/;
const POOL_FILE = /^[0-9a-f]{30}\.gz$/;

// The pool path "ab" + "cdef...gz" -> the md5 it names.
const md5Of = (dir, name) => dir + name.slice(0, 30);

const readSync = (blob) => new Uint8Array(new FileReaderSync().readAsArrayBuffer(blob));

// A stored file's bytes, or null when there is none or it cannot be read (the store let it go).
function storedBytes(blob, read) {
  if (!blob) return null;
  try {
    return read(blob);
  } catch {
    return null;
  }
}

// entries: Map(md5 -> pool entry). fetchFile(entry) blocks. standIn(entry) -> a Blob to answer
// with at once (stand-in.mjs), until release() drops them so a later lookup fetches the real file.
// stored(entry) -> the Blob the helper already stored for it, read here at once instead of
// asking the helper (one blocking round trip a file); readBlob reads it (FileReaderSync).
export function installFallback(
  module,
  {
    entries,
    fetchFile,
    onFailure = () => {},
    now,
    origin,
    standIn = () => null,
    stored = () => null,
    readBlob = readSync,
  },
) {
  const { FS, WORKERFS } = module;
  const clock = now ?? (() => performance.now());
  const started = origin ?? clock();
  const fetched = [];
  const failures = [];
  const standIns = [];
  let standing = true;
  const lookup = WORKERFS.node_ops.lookup;

  const directory = (parent, name) => WORKERFS.createNode(parent, name, DIR_MODE, 0);

  const file = (parent, name) => {
    const dir = FS.getPath(parent).slice(POOL.length + 1);
    const entry = entries.get(md5Of(dir, name));
    if (!entry) return null;
    const stand = standing && standIn(entry);
    if (stand) {
      const node = WORKERFS.createNode(parent, name, FILE_MODE, 0, new File([stand], name));
      standIns.push({ node, path: entry.path, name: entry.name, atMs: clock() - started });
      return node;
    }
    const at = clock();
    try {
      const kept = storedBytes(stored(entry), readBlob);
      const bytes = kept ?? fetchFile(entry);
      const ms = clock() - at;
      fetched.push({
        path: entry.path,
        name: entry.name,
        ms,
        bytes: bytes.length,
        atMs: at - started,
        stored: kept !== null,
      });
      return WORKERFS.createNode(parent, name, FILE_MODE, 0, new File([bytes], name));
    } catch (error) {
      failures.push({ path: entry.path, message: error.message, step: error.step });
      onFailure(error, entry);
      throw new FS.ErrnoError(ENOENT);
    }
  };

  WORKERFS.node_ops.lookup = (parent, name) => {
    const path = FS.getPath(parent);
    if ((path === "/content" && name === "pool") || (path === POOL && HEX2.test(name)))
      return directory(parent, name);
    const pool = path.startsWith(`${POOL}/`) && HEX2.test(path.slice(POOL.length + 1));
    return (pool && POOL_FILE.test(name) && file(parent, name)) || lookup(parent, name);
  };

  const release = () => {
    standing = false;
    for (const { node } of standIns) {
      FS.destroyNode(node);
      delete node.parent.contents?.[node.name];
    }
  };

  const report = () => ({
    fetched: [...fetched],
    standIns: standIns.map(({ path, name, atMs }) => ({ path, name, atMs })),
    failures: [...failures],
  });
  return { report, release };
}

export function fallbackSummary({ fetched, standIns = [], failures }) {
  const times = fetched.map((f) => f.ms);
  return {
    count: fetched.length,
    stored: fetched.filter((f) => f.stored).length,
    bytes: fetched.reduce((n, f) => n + f.bytes, 0),
    totalMs: Math.round(times.reduce((a, b) => a + b, 0)),
    maxMs: Math.round(Math.max(0, ...times)),
    failures,
    standIns: standIns.length,
    standInFiles: standIns.map(({ name, atMs }) => ({ name, atMs: Math.round(atMs) })),
    files: fetched.map(({ path, name, ms, bytes, atMs }) => ({
      path,
      name,
      bytes,
      ms: Math.round(ms),
      atMs: Math.round(atMs),
    })),
  };
}
