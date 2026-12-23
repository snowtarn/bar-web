import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import { CACHE_NAME } from "./cache-layout.mjs";
import { aliveLock, newContextId, useLock } from "./content-items.mjs";
import { withLock } from "./file-locks.mjs";
import { clearStored, storedBytes } from "./stored-files.mjs";

const MAP = [CACHE_NAME, "content", "maps"];
const ENGINE = [CACHE_NAME, "by-stamp", "s1"];

// A private file system with a file of `bytes` in each folder: [path, name, bytes].
async function rootWith(...files) {
  const root = fakeDirectory();
  for (const [path, name, bytes] of files) {
    let at = root;
    for (const part of path) at = await at.getDirectoryHandle(part, { create: true });
    at.files.set(name, { bytes: new Uint8Array(bytes), locked: false, modified: 1 });
  }
  return async () => root;
}

const playing = (fn) => withLock(aliveLock(newContextId()), fn, { mode: "shared" });

test("the size is the game's files and the engine's", async () => {
  assert.equal(await storedBytes(await rootWith([MAP, "a.sd7", 10], [ENGINE, "base.sdz", 3])), 13);
  assert.equal(await storedBytes(await rootWith()), 0);
});

test("clearing removes the game's and the engine's files", async () => {
  const root = await rootWith(
    [MAP, "a.sd7", 10],
    [[CACHE_NAME, "content", "packs"], "one.pack", 5],
    [ENGINE, "base.sdz", 3],
  );
  await clearStored(root);
  assert.equal(await storedBytes(root), 0);
});

test("clearing removes nothing beside the store", async () => {
  const root = await rootWith([["other"], "kept", 4], [MAP, "a.sd7", 10]);
  await clearStored(root);
  const other = await (await root()).getDirectoryHandle("other");
  assert.deepEqual([...other.files.keys()], ["kept"]);
});

test("with a game open, its map and the engine stay and the rest goes", async () => {
  const root = await rootWith([MAP, "played", 10], [MAP, "old", 20], [ENGINE, "base.sdz", 3]);
  const played = useLock({ name: "content" }, "maps/played");
  await playing(() => withLock(played, () => clearStored(root), { mode: "shared" }));
  assert.equal(await storedBytes(root), 13);
});

test("a browser without a store has nothing to clear", async () => {
  await clearStored(await rootWith());
});
