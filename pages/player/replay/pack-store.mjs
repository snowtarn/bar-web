// Pool files kept many to a stored file: the browser's origin private file system costs
// Firefox 7 to 19 ms and Chromium about 2 per file, and a start stores thousands. Files are
// written PACK_BYTES at a time as packs/<id>.pack (each file its own gzip, end to end) and
// packs/<id>.json ({members: [[path, md5, offset, length]]}). The index is written after the
// pack, so a pack is complete when its index can be read. Neither ever changes: a File of a
// pack that a running engine holds must stay readable. Data host bundles (data/bundles.mjs)
// are stored as the pack named by their hash. A pack that no context holds may be removed
// (content-items.mjs).

import { INDEX, PACK, PACKS } from "../../shared/content-store/cache-layout.mjs";
import { holdItems, packItem } from "../../shared/content-store/content-items.mjs";

export const PACK_BYTES = 8 * 2 ** 20;

// Where a File that a pack gave lies in its pack. Reading the pack itself costs one round trip to
// the browser for many neighbouring files, a Blob made of the members' Files one for each
// (engine-fs.mjs cacheReads).
const places = new WeakMap(); // member File -> {id, pack, offset}
export const packPlace = (file) => places.get(file) ?? null;

export const packable = (entry) => entry.md5 !== undefined && entry.path.startsWith("pool/");

// The index of `members` ({path, md5, bytes}) laid end to end, and the pack's size.
export function packLayout(members) {
  let offset = 0;
  const rows = members.map(({ path, md5, bytes }) => {
    const row = [path, md5, offset, bytes.length];
    offset += bytes.length;
    return row;
  });
  return { index: { members: rows }, size: offset };
}

// The members of `index` that are well formed, as {path, md5, offset, length}.
export function membersOf(index) {
  const rows = Array.isArray(index?.members) ? index.members : [];
  return rows
    .filter(
      ([path, md5, offset, length]) =>
        typeof path === "string" &&
        typeof md5 === "string" &&
        Number.isInteger(offset) &&
        Number.isInteger(length),
    )
    .map(([path, md5, offset, length]) => ({ path, md5, offset, length }));
}

async function readJson(handle) {
  try {
    return JSON.parse(await (await handle.getFile()).text());
  } catch {
    return null; // being written by another context
  }
}

export function createPackIndex(dir) {
  const byMd5 = new Map(); // md5 -> {id, path, offset, length}
  const known = new Map(); // id -> its members
  const files = new Map(); // id -> Promise<File>
  const packs = () => dir.getDirectoryHandle(PACKS, { create: true });
  const index = (id, members) => {
    for (const m of members) if (!byMd5.has(m.md5)) byMd5.set(m.md5, { id, ...m });
  };
  const learn = (id, members) => {
    known.set(id, members);
    index(id, members);
  };
  const forget = (gone) => {
    if (gone.length === 0) return;
    for (const id of gone) {
      known.delete(id);
      files.delete(id);
    }
    byMd5.clear();
    for (const [id, members] of known) index(id, members);
  };
  return {
    async refresh() {
      const at = await packs();
      const before = [...known.keys()]; // one written meanwhile may not be listed
      const listed = new Set();
      for await (const [name, handle] of at.entries()) {
        if (!name.endsWith(INDEX)) continue;
        const id = name.slice(0, -INDEX.length);
        listed.add(id);
        if (known.has(id)) continue;
        const read = await readJson(handle);
        if (read) learn(id, membersOf(read));
      }
      forget(before.filter((id) => !listed.has(id)));
    },
    learn,
    has: (id) => known.has(id),
    find: (md5) => byMd5.get(md5) ?? null,
    async file(member, name) {
      if (!files.has(member.id)) {
        const loading = packs()
          .then((at) => at.getFileHandle(member.id + PACK))
          .then((handle) => handle.getFile());
        loading.catch(() => files.delete(member.id));
        files.set(member.id, loading);
      }
      const pack = await files.get(member.id);
      const bytes = pack.slice(member.offset, member.offset + member.length);
      const file = new File([bytes], name, { lastModified: pack.lastModified });
      places.set(file, { id: member.id, pack, offset: member.offset });
      return file;
    },
    paths: () => new Set([...byMd5.values()].map((m) => m.path)),
  };
}

async function writeFile(at, name, bytes) {
  const access = await (await at.getFileHandle(name, { create: true })).createSyncAccessHandle();
  try {
    access.truncate(0);
    let written = 0;
    for (const chunk of bytes) written += access.write(chunk, { at: written });
    access.flush();
  } finally {
    access.close();
  }
}

export async function storePack(dir, index, id, chunks, rows) {
  await holdItems(dir, [packItem(id)]);
  const at = await dir.getDirectoryHandle(PACKS, { create: true });
  try {
    await writeFile(at, id + PACK, chunks);
    await writeFile(at, id + INDEX, [new TextEncoder().encode(JSON.stringify({ members: rows }))]);
  } catch (error) {
    for (const end of [INDEX, PACK]) await at.removeEntry(id + end).catch(() => {});
    throw error;
  }
  index.learn(id, membersOf({ members: rows }));
}

// Writes collected files as packs of about `limit` bytes. A pack that cannot be written
// (storage full) is noted and its files are only lost from the cache: the run has them
// from memory already.
export function createPackWriter(dir, index, { limit = PACK_BYTES, onNote = () => {} } = {}) {
  let members = [];
  let size = 0;
  let writing = Promise.resolve();
  const pending = new Map(); // md5 -> bytes, until its pack is written

  const write = (taken) =>
    storePack(
      dir,
      index,
      crypto.randomUUID(),
      taken.map((m) => m.bytes),
      packLayout(taken).index.members,
    );

  const flush = () => {
    const taken = members;
    members = [];
    size = 0;
    if (taken.length === 0) return writing;
    writing = writing
      .then(() => write(taken))
      .catch((error) => onNote(`${taken.length} files not kept: ${error?.message ?? error}`))
      .finally(() => {
        for (const m of taken) if (pending.get(m.md5) === m.bytes) pending.delete(m.md5);
      });
    return writing;
  };

  return {
    add(entry, bytes) {
      if (pending.has(entry.md5) || index.find(entry.md5)) return;
      members.push({ path: entry.path, md5: entry.md5, bytes });
      pending.set(entry.md5, bytes);
      size += bytes.length;
      if (size >= limit) flush();
    },
    pending: (md5) => pending.get(md5) ?? null,
    flush,
  };
}
