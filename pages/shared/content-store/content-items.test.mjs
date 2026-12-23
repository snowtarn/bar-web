import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import {
  evict,
  holdItems,
  noteItemsUsed,
  packItem,
  storedItems,
  trim,
  useLock,
} from "./content-items.mjs";
import { withLock } from "./file-locks.mjs";

const DAY = 86_400_000;
const NOW = 200 * DAY;
let stores = 0;

// A content directory with files {path: [bytes, days since written]}. Its name keeps the locks
// of one test apart from another's.
async function storeWith(files) {
  const dir = fakeDirectory(`content-${++stores}`);
  for (const [path, [bytes, age]] of Object.entries(files)) {
    const parts = path.split("/");
    let at = dir;
    for (const part of parts.slice(0, -1)) at = await at.getDirectoryHandle(part, { create: true });
    const modified = NOW - age * DAY;
    at.files.set(parts.at(-1), { bytes: new Uint8Array(bytes), locked: false, modified });
  }
  return dir;
}

const itemsOf = async (dir) => (await storedItems(dir)).map(({ item }) => item).sort();
const packFiles = (id, bytes, age) => ({
  [`packs/${id}.pack`]: [bytes, age],
  [`packs/${id}.json`]: [1, age],
});
// While `fn` runs another tab uses the item.
const usedElsewhere = (dir, item, fn) => withLock(useLock(dir, item), fn, { mode: "shared" });

test("a pack is one item with its index, and what has a cleanup of its own is none", async () => {
  const dir = await storeWith({
    ...packFiles("one", 10, 1),
    "maps/a.sd7": [5, 1],
    "tmp/x/half": [5, 1],
    "by-stamp/s1/engine/f": [5, 1],
    "uses/set.1": [5, 1],
    "used/set.1": [5, 1],
    "pool/ab/c.gz": [5, 1],
  });
  assert.deepEqual(await itemsOf(dir), ["maps/a.sd7", "packs/one"]);
  assert.equal((await storedItems(dir)).find(({ item }) => item === "packs/one").bytes, 11);
});

test("the content used longest ago goes first, and no more than asked for", async () => {
  const dir = await storeWith({
    "maps/new.sd7": [10, 1],
    "maps/old.sd7": [10, 9],
    ...packFiles("older", 9, 20),
  });
  assert.equal(await evict(dir, 15), 20);
  assert.deepEqual(await itemsOf(dir), ["maps/new.sd7"]);
});

test("a map written long ago but played lately stays", async () => {
  const dir = await storeWith({ "maps/loved.sd7": [10, 50], "maps/tried.sd7": [10, 5] });
  await usedElsewhere(dir, "maps/loved.sd7", () => noteItemsUsed(dir, NOW));
  await evict(dir, 1);
  assert.deepEqual(await itemsOf(dir), ["maps/loved.sd7"]);
});

test("what another tab uses stays, however old and however much is asked for", async () => {
  const dir = await storeWith({ "maps/used.sd7": [10, 50], "maps/free.sd7": [10, 1] });
  const freed = await usedElsewhere(dir, "maps/used.sd7", () => evict(dir, 1000));
  assert.equal(freed, 10);
  assert.deepEqual(await itemsOf(dir), ["maps/used.sd7"]);
});

test("what this tab holds stays", async () => {
  const dir = await storeWith(packFiles("mine", 10, 50));
  await holdItems(dir, [packItem("mine")]);
  assert.equal(await evict(dir, 1000), 0);
});

test("nothing is removed while a tab of an older page is open, which tells no use", async () => {
  const dir = await storeWith({ "maps/a.sd7": [10, 50] });
  const freed = await withLock("bar-web-content:alive:0b5e-uuid", () => evict(dir, 1000), {
    mode: "shared",
  });
  assert.equal(freed, 0);
});

test("a tab killed after it removed a pack's index leaves an item that is removed later", async () => {
  const dir = await storeWith({ "packs/half.pack": [10, 50] });
  assert.equal(await evict(dir, 1), 10);
  assert.deepEqual(await itemsOf(dir), []);
});

test("a file kept in place goes with its mark, and the mark goes first", async () => {
  const dir = await storeWith({ "maps/a.sd7": [10, 9], "maps/a.sd7.ok": [0, 9] });
  const maps = await dir.getDirectoryHandle("maps");
  const order = [];
  const remove = maps.removeEntry;
  maps.removeEntry = (name) => {
    order.push(name);
    return remove(name);
  };
  await evict(dir, 1);
  assert.deepEqual(order, ["a.sd7.ok", "a.sd7"]);
});

test("the store is kept within its cap", async () => {
  const dir = await storeWith({
    "maps/a.sd7": [10, 3],
    "maps/b.sd7": [10, 2],
    "maps/c.sd7": [10, 1],
  });
  assert.equal(await trim(dir, 30, NOW), 0);
  assert.equal(await trim(dir, 25, NOW), 10);
  assert.deepEqual(await itemsOf(dir), ["maps/b.sd7", "maps/c.sd7"]);
});

test("a use list that cannot be read, or an old one, does no harm", async () => {
  const dir = await storeWith({
    "maps/a.sd7": [10, 3],
    "used/damaged.199": [4, 1],
    "used/old.1": [4, 1],
  });
  await trim(dir, 30, NOW);
  assert.deepEqual([...(await dir.getDirectoryHandle("used")).files.keys()], ["damaged.199"]);
  assert.deepEqual(await itemsOf(dir), ["maps/a.sd7"]);
});
