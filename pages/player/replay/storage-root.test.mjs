import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { heldLocks } from "../../shared/content-store/file-locks.mjs";
import {
  heldInMemory,
  holdInMemory,
  storageRoot,
} from "../../shared/content-store/storage-root.mjs";
import { openCache, openCached, syncFiles } from "./opfs-cache.mjs";

const REFUSING = {
  getDirectory: async () => {
    throw new DOMException("Security error when calling GetDirectory", "SecurityError");
  },
};
const MAP = { path: "maps/a.sd7", stamp: "a", url: "https://data.example/maps/a.sd7" };

afterEach(() => holdInMemory(null));

// How often a store in the directory of `storageRoot` had to download the map.
async function downloads() {
  let asked = 0;
  const fetchFn = async () => {
    asked++;
    return new Response("a map");
  };
  const cache = await openCache("content");
  await syncFiles(cache, [MAP], { fetchFn });
  const [file] = await openCached(cache, [MAP]);
  assert.equal(await file.text(), "a map");
  return asked;
}

test("the browser's own file system is used where there is one", async () => {
  const own = {};
  assert.equal(await storageRoot({ getDirectory: async () => own }), own);
  assert.equal(heldInMemory(), null);
});

test("where the browser refuses, a file is downloaded once and read from memory", async () => {
  await storageRoot(REFUSING);
  assert.equal(await downloads(), 1);
  assert.equal(await downloads(), 0);
});

test("a worker given the files of another downloads none of them again", async () => {
  await storageRoot(REFUSING);
  await downloads();
  holdInMemory(structuredClone(heldInMemory()));
  assert.equal(await downloads(), 0);
});

test("files in memory need no locks that other tabs see", async () => {
  await storageRoot(REFUSING);
  assert.equal(await heldLocks(), null);
});
