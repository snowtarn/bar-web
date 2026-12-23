// What the content store (player/replay/opfs-cache.mjs) may remove again, as items: a pack with
// its index, or one file (a map, a replay, a package). Nothing here knows what an item is good
// for: a removed one is downloaded again when asked for.
// - In use: a context holds a shared Web Lock on each item from before it looks for it until the
//   context ends (holdItems). An item is removed only under its exclusive lock, taken without
//   waiting, so never one that a tab reads, writes or has planned with.
// - Last used: used/<set>.<day> lists the items in use when a game started. An item no list
//   names counts from when it was written.
// - A tab killed while it removes leaves a pack without its index, or a file without its mark.
//   Neither is taken as stored, and both are items still.

import {
  BY_STAMP,
  INDEX,
  LOOSE_POOL,
  MARK,
  PACK,
  PACKS,
  TMP,
  USED,
  USES,
} from "./cache-layout.mjs";
import { BUSY, heldLocks, holdWhileAlive, withLock } from "./file-locks.mjs";
import { DAY_MS, dayOf, noteSet } from "./stamp-cleanup.mjs";

const EVICT_LOCK = "bar-web-content:evict";
const ALIVE = "bar-web-content:alive:";
// Contexts that hold their items are named so. A tab of an older page holds none.
const HOLDS_ITEMS = "u-";
const FORGET_DAYS = 90;

export const aliveLock = (id) => `${ALIVE}${id}`;
export const newContextId = () => `${HOLDS_ITEMS}${crypto.randomUUID()}`;

export const packItem = (id) => `${PACKS}/${id}`;
const usePrefix = (dir) => `bar-web-content:use:${dir.name}/`;
export const useLock = (dir, item) => usePrefix(dir) + item;

const holding = new Map(); // lock name -> {held: Promise, settled: boolean}, for this context's life

function hold(name) {
  if (!holding.has(name)) {
    const one = { settled: false };
    one.held = holdWhileAlive(name).then(() => {
      one.settled = true;
    });
    holding.set(name, one);
  }
  return holding.get(name);
}

// Whether any had to be waited for: what was seen of it before may be gone.
export async function holdItems(dir, items) {
  const waited = items.map((item) => hold(useLock(dir, item))).filter((one) => !one.settled);
  await Promise.all(waited.map((one) => one.held));
  return waited.length > 0;
}

// --- the items ---

const OTHER = new Set([TMP, BY_STAMP, USES, USED, LOOSE_POOL]);

const cut = (path, end) => (path.endsWith(end) ? path.slice(0, -end.length) : null);

function itemOf(path) {
  if (path.startsWith(`${PACKS}/`)) return cut(path, INDEX) ?? cut(path, PACK) ?? path;
  return cut(path, MARK) ?? path;
}

async function* filesUnder(dir, prefix = "") {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === "file") yield { path: prefix + name, parent: dir, name, handle };
    else if (prefix !== "" || !OTHER.has(name)) yield* filesUnder(handle, `${prefix}${name}/`);
  }
}

// [{item, files, bytes, at}], `at` when it was last written or used, in ms.
export async function storedItems(dir) {
  const used = await lastUses(dir);
  const items = new Map();
  for await (const found of filesUnder(dir)) {
    const file = await found.handle.getFile().catch(() => null); // gone since it was listed
    if (!file) continue;
    const item = itemOf(found.path);
    const entry = items.get(item) ?? { item, files: [], bytes: 0, at: used.get(item) ?? 0 };
    entry.files.push(found);
    entry.bytes += file.size;
    entry.at = Math.max(entry.at, file.lastModified);
    items.set(item, entry);
  }
  return [...items.values()];
}

// --- when they were used ---

// Every tab's items in use now.
async function itemsInUse(dir) {
  const prefix = usePrefix(dir);
  const names = (await heldLocks()) ?? [];
  return names.filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length));
}

export async function noteItemsUsed(dir, now = Date.now()) {
  const items = await itemsInUse(dir);
  if (items.length > 0) await noteSet(dir, USED, items, now);
}

async function lastUses(dir) {
  const last = new Map();
  const lists = await dir.getDirectoryHandle(USED).catch(() => null);
  if (!lists) return last;
  for await (const [name, handle] of lists.entries()) {
    const at = Number(name.split(".").pop()) * DAY_MS;
    for (const item of await readList(handle)) last.set(item, Math.max(last.get(item) ?? 0, at));
  }
  return last;
}

// None from a list another tab is writing: it holds the items named.
async function readList(handle) {
  try {
    return JSON.parse(await (await handle.getFile()).text());
  } catch {
    return [];
  }
}

async function forgetOldLists(dir, now) {
  const lists = await dir.getDirectoryHandle(USED).catch(() => null);
  if (!lists) return;
  const old = [];
  for await (const name of lists.keys())
    if (!(Number(name.split(".").pop()) >= dayOf(now) - FORGET_DAYS)) old.push(name);
  for (const name of old) await lists.removeEntry(name).catch(() => {});
}

// --- removing ---

// What makes an item count as stored goes first.
const isProof = ({ name }) => name.endsWith(INDEX) || name.endsWith(MARK);

async function removeItem({ files, bytes }) {
  const proofs = files.filter(isProof);
  for (const { parent, name } of [...proofs, ...files.filter((f) => !isProof(f))])
    await parent.removeEntry(name);
  return bytes;
}

async function removeUnused(dir, item) {
  const removed = await withLock(
    useLock(dir, item.item),
    () => removeItem(item).catch(() => 0), // held open, or gone already
    { ifAvailable: true },
  );
  return removed === BUSY ? 0 : removed;
}

// A tab of an older page reads files without saying so.
const isOldPage = (name) => name.startsWith(ALIVE) && !name.startsWith(ALIVE + HOLDS_ITEMS);

// Whether any tab's worker has the store open, or cannot be asked.
export async function anyoneAlive() {
  const names = await heldLocks();
  return names === null || names.some((name) => name.startsWith(ALIVE));
}

async function mayEvict() {
  const names = await heldLocks();
  return names !== null && !names.some(isOldPage);
}

// Removes the least recently used items nobody uses until `bytes` are free. The bytes removed.
export function evict(dir, bytes) {
  return withLock(EVICT_LOCK, async () => {
    if (!(await mayEvict())) return 0;
    const items = (await storedItems(dir)).sort((a, b) => a.at - b.at);
    let freed = 0;
    for (const item of items) {
      if (freed >= bytes) break;
      freed += await removeUnused(dir, item);
    }
    return freed;
  });
}

// Keeps the store within `cap` bytes.
export async function trim(dir, cap, now = Date.now()) {
  await forgetOldLists(dir, now);
  const total = (await storedItems(dir)).reduce((n, { bytes }) => n + bytes, 0);
  return total > cap ? evict(dir, total - cap) : 0;
}
