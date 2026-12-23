import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import {
  createPackIndex,
  createPackWriter,
  membersOf,
  packable,
  packLayout,
  packPlace,
  storePack,
} from "./pack-store.mjs";

const member = (md5, text) => ({
  path: `pool/${md5.slice(0, 2)}/${md5.slice(2)}.gz`,
  md5,
  bytes: new TextEncoder().encode(text),
});
const packCount = (dir) =>
  [...(dir.dirs.get("packs")?.files.keys() ?? [])].filter((n) => n.endsWith(".pack")).length;
const textOf = async (file) => new TextDecoder().decode(await file.arrayBuffer());

test("only pool files with a hash go into packs", () => {
  assert.equal(packable({ path: "pool/ab/cd.gz", md5: "abcd" }), true);
  assert.equal(packable({ path: "maps/x.sd7", md5: "abcd" }), false);
  assert.equal(packable({ path: "pool/ab/cd.gz" }), false);
});

test("a pack lays its files end to end", () => {
  const { index, size } = packLayout([member("aa11", "one"), member("bb22", "three")]);
  assert.equal(size, 8);
  assert.deepEqual(
    index.members.map(([, md5, offset, length]) => [md5, offset, length]),
    [
      ["aa11", 0, 3],
      ["bb22", 3, 5],
    ],
  );
});

test("an index's malformed rows are left out", () => {
  const rows = [["pool/a", "aa", 0, 3], ["pool/b", "bb", "0", 3], "junk"];
  assert.deepEqual(membersOf({ members: rows }), [
    { path: "pool/a", md5: "aa", offset: 0, length: 3 },
  ]);
  assert.deepEqual(membersOf(null), []);
});

test("a written pack gives each file back as its own bytes", async () => {
  const dir = fakeDirectory();
  const index = createPackIndex(dir);
  const writer = createPackWriter(dir, index);
  writer.add(member("aa11", "one"), member("aa11", "one").bytes);
  writer.add(member("bb22", "three"), member("bb22", "three").bytes);
  await writer.flush();
  assert.equal(await textOf(await index.file(index.find("bb22"), "b")), "three");
  assert.equal(await textOf(await index.file(index.find("aa11"), "a")), "one");
});

test("a pack is written once the files collected reach the limit", async () => {
  const dir = fakeDirectory();
  const writer = createPackWriter(dir, createPackIndex(dir), { limit: 5 });
  writer.add(member("aa11", "one"), member("aa11", "one").bytes);
  assert.equal(packCount(dir), 0);
  writer.add(member("bb22", "three"), member("bb22", "three").bytes);
  await writer.flush();
  assert.equal(packCount(dir), 1);
});

test("a file waiting for its pack is given from memory, and kept once", async () => {
  const dir = fakeDirectory();
  const index = createPackIndex(dir);
  const writer = createPackWriter(dir, index);
  const one = member("aa11", "one");
  writer.add(one, one.bytes);
  writer.add(one, one.bytes);
  assert.equal(writer.pending("aa11"), one.bytes);
  await writer.flush();
  assert.equal(writer.pending("aa11"), null);
  assert.equal(index.paths().size, 1);
});

test("a pack that cannot be written is noted and its files are dropped", async () => {
  const dir = fakeDirectory();
  dir.getDirectoryHandle = async () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  const notes = [];
  const writer = createPackWriter(dir, createPackIndex(dir), { onNote: (n) => notes.push(n) });
  writer.add(member("aa11", "one"), member("aa11", "one").bytes);
  await writer.flush();
  assert.deepEqual(notes, ["1 files not kept: full"]);
  assert.equal(writer.pending("aa11"), null);
});

test("another context's index finds the packs on refresh", async () => {
  const dir = fakeDirectory();
  const writer = createPackWriter(dir, createPackIndex(dir));
  writer.add(member("aa11", "one"), member("aa11", "one").bytes);
  await writer.flush();
  const other = createPackIndex(dir);
  assert.equal(other.find("aa11"), null);
  await other.refresh();
  assert.equal(await textOf(await other.file(other.find("aa11"), "a")), "one");
});

test("a file a pack gives knows its place in the pack", async () => {
  const dir = fakeDirectory();
  const index = createPackIndex(dir);
  const writer = createPackWriter(dir, index);
  writer.add(member("aa11", "one"), member("aa11", "one").bytes);
  writer.add(member("bb22", "three"), member("bb22", "three").bytes);
  await writer.flush();
  const place = packPlace(await index.file(index.find("bb22"), "b"));
  assert.equal(place.offset, 3);
  assert.equal(await textOf(place.pack.slice(place.offset, place.offset + 5)), "three");
});

test("a file not from a pack has no place", () => {
  assert.equal(packPlace(new File(["x"], "x")), null);
});

test("a pack that was removed is forgotten, and a file it shared is found in another", async () => {
  const dir = fakeDirectory();
  const index = createPackIndex(dir);
  const shared = member("aa11", "one");
  const row = [shared.path, shared.md5, 0, shared.bytes.length];
  await storePack(dir, index, "first", [shared.bytes], [row]);
  await storePack(dir, index, "second", [shared.bytes], [row]);
  assert.equal(index.find("aa11").id, "first");
  for (const name of ["first.json", "first.pack"]) dir.dirs.get("packs").files.delete(name);
  await index.refresh();
  assert.equal(index.has("first"), false);
  assert.equal(index.find("aa11").id, "second");
});

test("a pack that could not be written whole leaves nothing behind", async () => {
  const dir = fakeDirectory();
  const full = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  await assert.rejects(
    storePack(dir, createPackIndex(dir), "half", { [Symbol.iterator]: full }, []),
  );
  assert.deepEqual([...dir.dirs.get("packs").files.keys()], []);
});
