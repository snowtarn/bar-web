import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeDirectory } from "../../../tests/fixtures/player/fake-opfs.mjs";
import { directoryHandle } from "../../../tests/fixtures/player/replay-files.mjs";
import {
  addStats,
  directoryAt,
  entryUrl,
  fileListSource,
  folderSource,
  lookupSource,
} from "./sources.mjs";

test("an entry's URL escapes its path and keeps its query", () => {
  assert.equal(entryUrl("/content", { path: "demos/a b.sdfz" }), "/content/demos/a%20b.sdfz");
  assert.equal(
    entryUrl("/content", { path: "maps/x.sd7", query: "?springname=X%201" }),
    "/content/maps/x.sd7?springname=X%201",
  );
});

test("the folder source reads files in place and downloads nothing", async () => {
  const source = folderSource(directoryHandle({ "pool/ab/cd.gz": "P", "maps/m.sd7": "M" }));
  const files = await source.files([
    { path: "maps/m.sd7" },
    { path: "pool/ab/cd.gz", stamp: "abcd" },
  ]);
  assert.deepEqual(await Promise.all(files.map((f) => f.text())), ["M", "P"]);
  assert.equal(source.stats().downloadedBytes, 0);
});

test("the folder source names the first file the folder lacks", async () => {
  const source = folderSource(directoryHandle({ "maps/m.sd7": "M" }));
  await assert.rejects(
    source.files([{ path: "maps/m.sd7" }, { path: "pool/ab/cd.gz" }]),
    /the BAR folder has no pool\/ab\/cd.gz/,
  );
});

test("directoryAt walks a path of directories", async () => {
  const dir = await directoryAt(directoryHandle({ "a/b/c.txt": "C" }), "a/b/");
  assert.equal(await (await (await dir.getFileHandle("c.txt")).getFile()).text(), "C");
});

test("bytes not downloaded in a call count as reused", () => {
  const total = { downloadedFiles: 1, downloadedBytes: 10, reusedBytes: 0, seconds: 1 };
  const download = { downloadedFiles: 1, downloadedBytes: 3, seconds: 0.5 };
  addStats(total, download, [new Blob(["abc"]), new Blob(["defgh"])]);
  assert.deepEqual(total, {
    downloadedFiles: 2,
    downloadedBytes: 13,
    reusedBytes: 5,
    seconds: 1.5,
  });
});

const picked = (path, text) => [path, new Blob([text])];

test("a chosen folder's files are found by their path inside the data folder", async () => {
  const source = fileListSource([
    picked("data/pool/ab/cd.gz", "P"),
    picked("data/maps/m.sd7", "M"),
  ]);
  const files = await source.files([{ path: "maps/m.sd7" }, { path: "pool/ab/cd.gz" }]);
  assert.deepEqual(await Promise.all(files.map((f) => f.text())), ["M", "P"]);
});

test("the folder around the data folder works too, and a missing file is named", async () => {
  const source = fileListSource([picked("BAR/data/pool/ab/cd.gz", "P")]);
  assert.equal(await (await source.files([{ path: "pool/ab/cd.gz" }]))[0].text(), "P");
  await assert.rejects(source.files([{ path: "maps/m.sd7" }]), /the BAR folder has no maps\/m.sd7/);
});

test("a lookup source says what is not stored yet, with the sizes expected", async () => {
  const cache = fakeDirectory();
  const maps = await cache.getDirectoryHandle("maps", { create: true });
  await maps.getFileHandle("stored.sd7", { create: true });
  const source = lookupSource("/content", cache);
  const missing = await source.missing([
    { path: "maps/stored.sd7", estimate: 100 },
    { path: "pool/cd/new.gz", estimate: 300 },
    { path: "pool/ef/exact.gz", size: 50 },
  ]);
  const { entries, ...sums } = missing;
  assert.deepEqual(sums, { files: 2, bytes: 350, estimated: true, storedFiles: 1 });
  assert.equal(entries.length, 2);
});
