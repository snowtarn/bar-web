// Removes engine files kept by stamp (player/replay/opfs-cache.mjs: by-stamp/<stamp dir>/<path>),
// which are never replaced. Each run names its stamps in uses/<set>.<day> (write-once, one a day per set);
// stamps no run named within KEEP_DAYS go, under the writers' lock every download holds shared.
// A stamp directory with a file written within KEEP_DAYS stays, for tabs of older pages that
// write no lists. An unreadable list stops the cleanup.

import { BY_STAMP, USES, WRITERS_LOCK } from "./cache-layout.mjs";
import { withLock } from "./file-locks.mjs";
import { openSyncAccess } from "./sync-access.mjs";

export const KEEP_DAYS = 14;
export const DAY_MS = 86_400_000;

export const dayOf = (ms) => Math.floor(ms / DAY_MS);

// The same set gets the same name.
export async function setName(stampDirs) {
  const text = [...stampDirs].sort().join("\n");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Two tabs may note the same set at once: the second finds the file taken.
export async function noteSet(dir, folder, set, now) {
  const uses = await dir.getDirectoryHandle(folder, { create: true });
  const name = `${await setName(set)}.${dayOf(now)}`;
  if (await exists(uses, name)) return;
  try {
    const access = await openSyncAccess(await uses.getFileHandle(name, { create: true }));
    try {
      access.write(new TextEncoder().encode(JSON.stringify([...set])), { at: 0 });
      access.flush();
    } finally {
      access.close();
    }
  } catch (error) {
    if (error?.name !== "NoModificationAllowedError") throw error;
  }
}

export const noteStampsUsed = (dir, stampDirs, now = Date.now()) =>
  noteSet(dir, USES, stampDirs, now);

async function exists(dir, name) {
  return dir.getFileHandle(name).then(
    () => true,
    () => false,
  );
}

// Resolves 0 when something is being written.
export async function removeUnusedStamps(dir, now = Date.now()) {
  const removed = await withLock(WRITERS_LOCK, () => sweep(dir, now), { ifAvailable: true });
  return typeof removed === "number" ? removed : 0;
}

async function sweep(dir, now) {
  const uses = await dir.getDirectoryHandle(USES).catch(() => null);
  const byStamp = await dir.getDirectoryHandle(BY_STAMP).catch(() => null);
  if (!uses || !byStamp) return 0;
  const lists = await readLists(uses, dayOf(now) - KEEP_DAYS);
  if (!lists) return 0;
  const unused = [];
  for await (const [name, handle] of byStamp.entries())
    if (!lists.keep.has(name) && !(await writtenSince(handle, now - KEEP_DAYS * DAY_MS)))
      unused.push(name);
  for (const name of unused) await byStamp.removeEntry(name, { recursive: true });
  for (const name of lists.stale) await uses.removeEntry(name);
  return unused.length;
}

// null when a list cannot be read (being written, or damaged).
async function readLists(uses, firstDay) {
  const keep = new Set();
  const stale = [];
  for await (const [name, handle] of uses.entries()) {
    const day = Number(name.split(".").pop());
    if (!(day >= firstDay)) {
      stale.push(name);
      continue;
    }
    try {
      for (const stamp of JSON.parse(await (await handle.getFile()).text())) keep.add(stamp);
    } catch {
      return null;
    }
  }
  return { keep, stale };
}

// `since` in ms.
async function writtenSince(dir, since) {
  for await (const [, handle] of dir.entries()) {
    if (handle.kind === "directory") {
      if (await writtenSince(handle, since)) return true;
    } else if ((await handle.getFile()).lastModified > since) return true;
  }
  return false;
}
