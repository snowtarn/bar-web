import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import { WRITERS_LOCK } from "./cache-layout.mjs";
import { withLock } from "./file-locks.mjs";
import { KEEP_DAYS, noteStampsUsed, removeUnusedStamps, setName } from "./stamp-cleanup.mjs";

const DAY = 86_400_000;
const NOW = 100 * DAY;
const LONG_AGO = NOW - (KEEP_DAYS + 5) * DAY;

// A cache with an engine file under each stamp, written `at` (ms).
async function cacheWith(stamps, at = LONG_AGO) {
  const dir = fakeDirectory();
  const byStamp = await dir.getDirectoryHandle("by-stamp", { create: true });
  for (const stamp of stamps) {
    const engine = await (
      await byStamp.getDirectoryHandle(stamp, { create: true })
    ).getDirectoryHandle("engine", { create: true });
    await engine.getFileHandle("spring.wasm", { create: true });
    engine.files.get("spring.wasm").modified = at;
  }
  return dir;
}

const stampsIn = async (dir) => [...(await dir.getDirectoryHandle("by-stamp")).dirs.keys()].sort();

test("the stamps no recent run used are removed, those of runs within the days kept", async () => {
  const dir = await cacheWith(["sOld", "sShared", "sNew", "sBarb"]);
  await noteStampsUsed(dir, ["sOld", "sShared"], LONG_AGO);
  await noteStampsUsed(dir, ["sShared", "sNew"], NOW);
  await noteStampsUsed(dir, ["sBarb"], NOW - (KEEP_DAYS - 1) * DAY);
  assert.equal(await removeUnusedStamps(dir, NOW), 1);
  assert.deepEqual(await stampsIn(dir), ["sBarb", "sNew", "sShared"]);
});

test("the lists of runs older than the days are removed with their stamps", async () => {
  const dir = await cacheWith(["sOld"]);
  await noteStampsUsed(dir, ["sOld"], LONG_AGO);
  await removeUnusedStamps(dir, NOW);
  assert.deepEqual([...(await dir.getDirectoryHandle("uses")).files.keys()], []);
});

test("a stamp whose files were written within the days stays, though no list names it", async () => {
  const dir = await cacheWith(["sRecent"], NOW - DAY);
  await noteStampsUsed(dir, ["sOther"], NOW);
  assert.equal(await removeUnusedStamps(dir, NOW), 0);
  assert.deepEqual(await stampsIn(dir), ["sRecent"]);
});

test("nothing is removed while something is being written", async () => {
  const dir = await cacheWith(["sOld"]);
  await noteStampsUsed(dir, ["sNew"], NOW);
  const removed = await withLock(WRITERS_LOCK, () => removeUnusedStamps(dir, NOW), {
    mode: "shared",
  });
  assert.equal(removed, 0);
  assert.deepEqual(await stampsIn(dir), ["sOld"]);
});

test("a list that cannot be read stops the cleanup", async () => {
  const dir = await cacheWith(["sOld"]);
  await noteStampsUsed(dir, ["sNew"], NOW);
  const uses = await dir.getDirectoryHandle("uses");
  await uses.getFileHandle(`half.${Math.floor(NOW / DAY)}`, { create: true }); // empty: being written
  assert.equal(await removeUnusedStamps(dir, NOW), 0);
});

test("a set of stamps is noted once a day, under a name of the set alone", async () => {
  const dir = fakeDirectory();
  await noteStampsUsed(dir, ["sA", "sB"], NOW);
  await noteStampsUsed(dir, ["sB", "sA"], NOW + 1000);
  const names = [...(await dir.getDirectoryHandle("uses")).files.keys()];
  assert.deepEqual(names, [`${await setName(["sA", "sB"])}.${NOW / DAY}`]);
});
