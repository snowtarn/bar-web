// Room in the browser's storage for what a start downloads. The browser says how much is left
// (navigator.storage.estimate), but Chrome says 10 GiB whatever the device has, so a download
// that fails for want of space is also answered by making room, once. Room is made by removing
// the least recently used content that nobody uses (content-items.mjs), and a start that still
// does not fit ends with a StorageShort.

import { evict } from "../../shared/content-store/content-items.mjs";
import { expectedBytes, sortEntries, withAskedSizes } from "./opfs-cache.mjs";
import { isStorageFull, StorageShort } from "./storage-full.mjs";

const MB = 1e6;
// What the store keeps from one game to the next: the game (about 110 MB) and some 90 maps, which
// is nearly every map a keen player meets (the 60 most played, 80 % of the games, are 5 GB).
const KEPT_BYTES = 8000 * MB;
// And never more than this share of what the browser grants the site.
const KEPT_SHARE = 0.5;
// With this much left a start fits, and is not held up to work out what it needs.
const ROOMY_BYTES = 1000 * MB;
// Beyond the plan: the engine's files, the textures and sounds a game reads as it goes, and the
// up to 128 MiB that Chrome sets aside past the end of a file while it is written.
const MARGIN_BYTES = 250 * MB;

// Room for the lists that tell what a start needs.
const LISTS_BYTES = 5 * MB;

async function bytesLeft(storage) {
  try {
    const { quota, usage } = await storage.estimate();
    return Number.isFinite(quota - usage) ? quota - usage : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY; // not told: the download finds out
  }
}

export async function keptBytes(storage = globalThis.navigator?.storage) {
  try {
    const { quota } = await storage.estimate();
    return Number.isFinite(quota) ? Math.min(KEPT_BYTES, quota * KEPT_SHARE) : KEPT_BYTES;
  } catch {
    return KEPT_BYTES; // not told
  }
}

// Bytes a start still has to download. `needed` {all, fetched}: replay-content.mjs startEntries.
// Everything the start needs is held from here on, so that making room leaves it.
export async function missingBytes(dir, { all, fetched }, fetchFn = fetch) {
  const { missing } = await sortEntries(dir, all);
  const wanted = new Set(fetched);
  const sized = await withAskedSizes(
    missing.filter((entry) => wanted.has(entry)),
    fetchFn,
  );
  return sized.reduce((n, entry) => n + expectedBytes(entry), 0);
}

async function freed(dir, bytes, onNote) {
  const removed = await evict(dir, bytes);
  onNote(`${Math.round(removed / MB)} MB of content not used lately removed to make room`);
  return removed;
}

async function makeRoom(dir, needed, left, onNote) {
  const short = needed + MARGIN_BYTES - left;
  if (short > 0 && left + (await freed(dir, short, onNote)) < needed)
    throw new StorageShort(needed);
}

// After a write failed: how much is left is not known, only that it was too little.
async function makeSomeRoom(dir, needed, onNote) {
  if ((await freed(dir, needed + MARGIN_BYTES, onNote)) === 0) throw new StorageShort(needed);
}

// Runs `work`, a start's downloads, with room for them. `missing` resolves the bytes it needs.
export async function withRoom(
  dir,
  missing,
  work,
  { storage = globalThis.navigator?.storage, onNote = () => {} } = {},
) {
  let needed = 0;
  const plan = async () => {
    needed = await missing().catch(async (error) => {
      if (!isStorageFull(error)) throw error;
      await freed(dir, LISTS_BYTES, onNote);
      return missing();
    });
    return needed;
  };
  try {
    const left = await bytesLeft(storage);
    if (left < ROOMY_BYTES) await makeRoom(dir, await plan(), left, onNote);
    return await work().catch(async (error) => {
      if (!isStorageFull(error)) throw error;
      await makeSomeRoom(dir, await plan(), onNote);
      return work();
    });
  } catch (error) {
    throw isStorageFull(error) ? new StorageShort(needed) : error;
  }
}
