// The stored game files for the settings on the site's pages: their size, and clearing them. Only
// the store is touched: settings, sign-ins and the list of past games are kept elsewhere.
// Clearing leaves what a game in another tab uses. Its content is held item by item
// (content-items.mjs). Engine files say no use, so they stay while any worker of a game lives.

import { BY_STAMP, CACHE_NAME, CONTENT, LOOSE_POOL, WRITERS_LOCK } from "./cache-layout.mjs";
import { anyoneAlive, evict, storedItems } from "./content-items.mjs";
import { withLock } from "./file-locks.mjs";

const inBrowser = () => globalThis.navigator.storage.getDirectory();
const within = (dir, name) => dir?.getDirectoryHandle(name).catch(() => null) ?? null;

async function bytesUnder(dir) {
  let bytes = 0;
  for await (const [, handle] of dir.entries())
    bytes += handle.kind === "directory" ? await bytesUnder(handle) : await sizeOf(handle);
  return bytes;
}

const sizeOf = (handle) =>
  handle.getFile().then(
    (file) => file.size,
    () => 0, // gone since it was listed
  );

const itemBytes = async (content) =>
  (await storedItems(content)).reduce((sum, { bytes }) => sum + bytes, 0);

// `root`: resolves the private file system's directory. Rejects where the browser refuses it.
export async function storedBytes(root = inBrowser) {
  const cache = await within(await root(), CACHE_NAME);
  const content = await within(cache, CONTENT);
  const engines = await within(cache, BY_STAMP);
  return (content ? await itemBytes(content) : 0) + (engines ? await bytesUnder(engines) : 0);
}

export async function clearStored(root = inBrowser) {
  const cache = await within(await root(), CACHE_NAME);
  if (!cache) return;
  const content = await within(cache, CONTENT);
  if (content) await evict(content, Number.POSITIVE_INFINITY);
  await withLock(WRITERS_LOCK, () => removeUnheld(cache, content), { ifAvailable: true });
}

// The engine files, and the loose pool files of before packs.
async function removeUnheld(cache, content) {
  if (await anyoneAlive()) return;
  await cache.removeEntry(BY_STAMP, { recursive: true }).catch(() => {});
  await content?.removeEntry(LOOSE_POOL, { recursive: true }).catch(() => {});
}
