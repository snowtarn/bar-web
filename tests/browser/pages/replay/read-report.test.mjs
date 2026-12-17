import assert from "node:assert/strict";
import { test } from "node:test";
import {
  kindOf,
  nameIndex,
  needsSimulation,
  neverRead,
  onlyIn,
  poolMd5,
  summarize,
} from "./read-report.mjs";

const md5 = (n) => `${String(n).padStart(2, "0")}${"a".repeat(30)}`;
const poolPath = (n) => `/content/pool/${md5(n).slice(0, 2)}/${md5(n).slice(2)}.gz`;
const row = (n, size, bytesIn) => ({
  path: poolPath(n),
  size,
  bytes: Object.values(bytesIn).reduce((a, b) => a + b, 0),
  bytesIn,
});
const names = nameIndex([
  { md5: md5(1), name: "units/armpw.lua" },
  { md5: md5(2), name: "objects3d/armpw.s3o" },
  { md5: md5(3), name: "sounds/boom.wav" },
  { md5: md5(4), name: "luarules/gadgets/a.lua" },
  { md5: md5(5), name: "unittextures/a.dds" },
]);

test("files are sorted by their name in the package", () => {
  assert.equal(kindOf("units/armpw.lua"), "definitions");
  assert.equal(kindOf("luarules/gadgets/a.lua"), "lua");
  assert.equal(kindOf("Objects3d/ARM/a.S3O"), "models");
  assert.equal(kindOf("unittextures/a.dds"), "images");
  assert.equal(kindOf("sounds/boom.wav"), "sounds");
  assert.equal(kindOf("readme.txt"), "other");
});

test("a pool path names its file's md5", () => {
  assert.equal(poolMd5(poolPath(7)), md5(7));
  assert.equal(poolMd5("/content/maps/a.sd7"), null);
});

test("a file needed only by the archive check is told apart from one the simulation reads", () => {
  assert.equal(needsSimulation(row(1, 10, { archive: 10 })), false);
  assert.equal(needsSimulation(row(1, 10, { archive: 10, load: 3 })), true);
});

test("the summary counts files, stored size and bytes read per kind", () => {
  const rows = [
    row(1, 100, { archive: 100, load: 100 }),
    row(2, 50, { archive: 50 }),
    row(3, 20, { archive: 20, play: 5 }),
    { path: "/content/maps/m.sd7", size: 1000, bytes: 300, bytesIn: { archive: 300 } },
  ];
  const { kinds, groups } = summarize(rows, names);
  assert.deepEqual(kinds.definitions.needed, { files: 1, size: 100, bytesRead: 200 });
  assert.deepEqual(kinds.models.checksumOnly, { files: 1, size: 50, bytesRead: 50 });
  assert.equal(kinds.sounds.read_play, 5);
  assert.deepEqual(groups.map.checksumOnly, { files: 1, size: 1000, bytesRead: 300 });
});

test("files of the package that nothing read are totalled, each once", () => {
  const sdp = [{ md5: md5(1) }, { md5: md5(2) }, { md5: md5(2) }, { md5: md5(3) }];
  const total = neverRead(sdp, [row(1, 1, {})], () => 10);
  assert.deepEqual(total, { files: 2, size: 20 });
});

test("what drawing adds is the files only the viewer's run needed beyond the archive check", () => {
  const base = [row(1, 1, { archive: 1, load: 1 }), row(2, 1, { archive: 1 })];
  const viewer = [
    row(1, 1, { archive: 1, load: 1 }),
    row(2, 1, { archive: 1, play: 1 }),
    row(3, 1, { archive: 1 }),
    row(4, 1, { play: 1 }),
  ];
  assert.deepEqual(
    onlyIn(viewer, base).map((r) => r.path),
    [poolPath(2), poolPath(4)],
  );
});
