import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import { errorText } from "./error-text.mjs";
import { isStorageFull, StorageShort, shortageIn } from "./storage-full.mjs";
import { keptBytes, missingBytes, withRoom } from "./storage-room.mjs";

const MB = 1e6;
let stores = 0;

const leaving = (left) => ({ estimate: async () => ({ quota: left + 5 * MB, usage: 5 * MB }) });
const full = () => new DOMException("no space", "QuotaExceededError");

async function storeWithMap(bytes) {
  const dir = fakeDirectory(`room-${++stores}`);
  const maps = await dir.getDirectoryHandle("maps", { create: true });
  maps.files.set("old.sd7", { bytes: new Uint8Array(bytes), locked: false, modified: 1 });
  return { dir, maps: () => [...maps.files.keys()] };
}

test("with plenty of space the start is not asked what it needs", async () => {
  const { dir, maps } = await storeWithMap(1);
  const never = () => assert.fail("asked");
  assert.equal(
    await withRoom(dir, never, async () => "done", { storage: leaving(5000 * MB) }),
    "done",
  );
  assert.deepEqual(maps(), ["old.sd7"]);
});

test("a browser that does not tell the space left is taken at its word later", async () => {
  const { dir } = await storeWithMap(1);
  const storage = { estimate: () => Promise.reject(new Error("no")) };
  assert.equal(
    await withRoom(
      dir,
      () => assert.fail("asked"),
      async () => 1,
      { storage },
    ),
    1,
  );
});

test("content not used lately makes room for a start that would not fit", async () => {
  const { dir, maps } = await storeWithMap(20 * MB);
  await withRoom(
    dir,
    async () => 40 * MB,
    async () => {},
    { storage: leaving(30 * MB) },
  );
  assert.deepEqual(maps(), []);
});

test("a start that does not fit even then is refused before it downloads", async () => {
  const { dir } = await storeWithMap(1 * MB);
  const work = () => assert.fail("downloaded");
  await assert.rejects(
    withRoom(dir, async () => 400 * MB, work, { storage: leaving(30 * MB) }),
    (error) => shortageIn(errorText(error)) === 400 * MB,
  );
});

test("a pack needs room for its files unpacked, not for the bytes sent", async () => {
  const { dir } = await storeWithMap(1);
  const pack = { path: "packs/x.pack", stamp: "x", size: 10, packed: 4 };
  const entry = { ...pack, bundle: { sha256: "x", members: [["y", 0, 10]] } };
  assert.equal(await missingBytes(dir, { all: [entry], fetched: [entry] }), 10);
});

test("a download that finds the storage full makes room and goes on, once", async () => {
  const { dir, maps } = await storeWithMap(1 * MB);
  let runs = 0;
  const work = async () => {
    if (++runs === 1) throw new Error("maps/x: failed", { cause: full() });
    return "done";
  };
  const storage = leaving(10_000 * MB);
  assert.equal(await withRoom(dir, async () => 40 * MB, work, { storage }), "done");
  assert.deepEqual(maps(), []);
});

test("storage still full after that says how much the start needs", async () => {
  const { dir } = await storeWithMap(1 * MB);
  const work = () => Promise.reject(full());
  const storage = leaving(10_000 * MB);
  const short = (error) => error instanceof StorageShort && /40000000/.test(error.message);
  await assert.rejects(
    withRoom(dir, async () => 40 * MB, work, { storage }),
    short,
  );
  await assert.rejects(
    withRoom(dir, async () => 40 * MB, work, { storage }),
    short,
  ); // none left
});

test("another failure is left as it is", async () => {
  const { dir, maps } = await storeWithMap(1);
  const lost = new Error("offline");
  const work = () => Promise.reject(lost);
  await assert.rejects(
    withRoom(dir, async () => 1, work, { storage: leaving(10_000 * MB) }),
    lost,
  );
  assert.deepEqual(maps(), ["old.sd7"]);
  assert.equal(isStorageFull(lost), false);
  assert.equal(shortageIn("offline"), null);
});

test("storage too full for the lists that tell what is needed makes room for them", async () => {
  const { dir, maps } = await storeWithMap(1 * MB);
  let asked = 0;
  const missing = async () => {
    if (++asked === 1) throw full();
    return 1 * MB;
  };
  await withRoom(dir, missing, async () => {}, { storage: leaving(2 * MB) });
  assert.deepEqual(maps(), []);
});

test("the store keeps 8 GB, or half of what the browser grants where that is less", async () => {
  const granting = (quota) => ({ estimate: async () => ({ quota, usage: 0 }) });
  assert.equal(await keptBytes(granting(100_000 * MB)), 8000 * MB);
  assert.equal(await keptBytes(granting(3000 * MB)), 1500 * MB);
  assert.equal(await keptBytes({ estimate: () => Promise.reject(new Error("no")) }), 8000 * MB);
});
