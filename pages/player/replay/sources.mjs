// Where game content comes from: files(entries) -> the File of each entry, by path in a BAR data
// folder's layout. An entry is {path, stamp?, query?}: the stamp says when a cached copy is still
// good (none for an index that changes, such as versions.gz); the query is a hint for a
// pass-through (a map's name).

import {
  encodePath,
  expectedBytes,
  openCached,
  openFiles,
  storedPaths,
  syncFiles,
  withAskedSizes,
} from "./opfs-cache.mjs";

const NO_DOWNLOADS = { downloadedFiles: 0, downloadedBytes: 0, reusedBytes: 0, seconds: 0 };

// Pool files have no size up front, so syncFiles cannot count their reused bytes itself.
export function addStats(total, download, files) {
  const bytes = files.reduce((n, file) => n + file.size, 0);
  total.downloadedFiles += download.downloadedFiles;
  total.downloadedBytes += download.downloadedBytes;
  total.reusedBytes += bytes - download.downloadedBytes;
  total.seconds += download.seconds;
}

export function entryUrl(base, entry) {
  return `${base}/${encodePath(entry.path)}${entry.query ?? ""}`;
}

// For telling a person before a download starts. `entries`: the missing ones, with the sizes asked for.
async function missingOf(base, cacheDir, entries, fetchFn) {
  const stored = await storedPaths(cacheDir);
  const wanted = entries.filter((e) => !stored.has(e.path));
  const asked = wanted.map((e) => ({ ...e, url: entryUrl(base, e) }));
  const missing = await withAskedSizes(asked, fetchFn);
  return {
    files: missing.length,
    bytes: missing.reduce((n, e) => n + expectedBytes(e), 0),
    estimated: missing.some((e) => e.size === undefined),
    storedFiles: entries.length - missing.length,
    entries: missing,
  };
}

// For looking before downloading: the page cannot write the cache, a worker does, so files are
// fetched without being kept. fetchFn: store-fetch.mjs storeFetch.
export function lookupSource(base, cacheDir, fetchFn = fetch) {
  return {
    kind: "http",
    stored: () => storedPaths(cacheDir),
    missing: (entries) => missingOf(base, cacheDir, entries, fetchFn),
    async files(entries) {
      const answers = await Promise.all(entries.map((e) => fetchFn(entryUrl(base, e))));
      return Promise.all(answers.map((answer) => answer.blob()));
    },
  };
}

// base: the layout's root URL path ("/content"); cacheDir mirrors that layout in OPFS.
export function httpSource(base, cacheDir, syncOptions = {}) {
  const stats = { ...NO_DOWNLOADS };
  return {
    kind: "http",
    stats: () => ({ ...stats }),
    stored: () => storedPaths(cacheDir),
    missing: (entries) => missingOf(base, cacheDir, entries, syncOptions.fetchFn),
    async files(entries) {
      const downloads = entries.map((e) => ({ ...e, url: entryUrl(base, e) }));
      const download = await syncFiles(cacheDir, downloads, syncOptions);
      const files = await openCached(cacheDir, entries);
      addStats(stats, download, files);
      return files;
    },
  };
}

export function folderSource(dir) {
  return {
    kind: "folder",
    stats: () => ({ ...NO_DOWNLOADS }),
    async files(entries) {
      try {
        return await openFiles(dir, entries);
      } catch (error) {
        if (error?.name !== "NotFoundError") throw error;
        const missing = await firstMissing(dir, entries);
        throw new Error(`the BAR folder has no ${missing ?? "file of this replay"}`);
      }
    },
  };
}

// Sequential: only for the error message.
async function firstMissing(dir, entries) {
  for (const entry of entries) {
    try {
      await openFiles(dir, [entry]);
    } catch {
      return entry.path;
    }
  }
  return null;
}

export async function directoryAt(root, path) {
  let dir = root;
  for (const part of path.split("/").filter(Boolean)) dir = await dir.getDirectoryHandle(part);
  return dir;
}

// From <input type=file webkitdirectory>, which every current browser has (the folder picker is
// Chromium only). `chosen` is [webkitRelativePath, File], read on the page because WebKit's copy
// of a File sent to a worker loses it.
export function fileListSource(chosen) {
  const root = dataRoot(chosen.map(([path]) => path));
  const byPath = new Map(chosen.map(([path, file]) => [path.slice(root.length), file]));
  return {
    kind: "files",
    stats: () => ({ ...NO_DOWNLOADS }),
    async files(entries) {
      return entries.map((entry) => {
        const file = byPath.get(entry.path);
        if (!file) throw new Error(`the BAR folder has no ${entry.path}`);
        return file;
      });
    },
  };
}

// The picked folder may be the one holding the launcher's "data" folder.
function dataRoot(relativePaths) {
  const first = relativePaths[0] ?? "";
  const folder = `${first.split("/")[0]}/`;
  const hasPool = (prefix) => relativePaths.some((p) => p.startsWith(`${prefix}pool/`));
  return !hasPool(folder) && hasPool(`${folder}data/`) ? `${folder}data/` : folder;
}
