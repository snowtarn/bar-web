import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryDirectory } from "./memory-directory.mjs";

const isAbsent = { name: "NotFoundError" };

async function write(directory, name, ...chunks) {
  const handle = await directory.getFileHandle(name, { create: true });
  const access = await handle.createSyncAccessHandle();
  access.truncate(0);
  for (const chunk of chunks) access.write(new TextEncoder().encode(chunk));
  access.close();
  return handle;
}

const read = async (directory, name) =>
  (await (await directory.getFileHandle(name)).getFile()).text();

test("a file reads as it was last written", async () => {
  const root = memoryDirectory();
  await write(root, "a", "old");
  await write(root, "a", "new ", "text");
  assert.equal(await read(root, "a"), "new text");
});

test("a moved file is only under its new name", async () => {
  const root = memoryDirectory();
  const maps = await root.getDirectoryHandle("maps", { create: true });
  await (await write(root, "download", "a map")).move(maps, "a.sd7");
  assert.equal(await read(maps, "a.sd7"), "a map");
  await assert.rejects(root.getFileHandle("download"), isAbsent);
});

test("what is not there, or was removed, is not found", async () => {
  const root = memoryDirectory();
  await write(root, "a", "text");
  await root.removeEntry("a");
  await assert.rejects(root.getFileHandle("a"), isAbsent);
  await assert.rejects(root.getDirectoryHandle("maps"), isAbsent);
  await assert.rejects(root.removeEntry("a"), isAbsent);
});

test("a listing names files and directories", async () => {
  const root = memoryDirectory();
  await write(root, "a", "text");
  await root.getDirectoryHandle("maps", { create: true });
  const kinds = [];
  for await (const [name, { kind }] of root.entries()) kinds.push([name, kind]);
  assert.deepEqual(kinds, [
    ["a", "file"],
    ["maps", "directory"],
  ]);
});
