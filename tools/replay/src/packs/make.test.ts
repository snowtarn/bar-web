import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { brotliDecompressSync, gzipSync } from "node:zlib";
import type { GamePack, PackGroup } from "../../../../pages/player/data/bundles.mjs";
import { parsePackList } from "../../../../pages/player/data/bundles.mjs";
import { contentOf, makePacks, packListText, reuse, runsOf } from "./make.ts";

const hash = (kind: string, bytes: Uint8Array) => createHash(kind).update(bytes).digest("hex");
const TANK = Buffer.from("tank tank tank tank");
const PLANE = Buffer.from("plane plane");
const [tank, plane] = [hash("md5", TANK), hash("md5", PLANE)];
const pool = new Map([
  [tank, gzipSync(TANK)],
  [plane, gzipSync(PLANE)],
]);
const sizes = new Map([
  [tank, TANK.length],
  [plane, PLANE.length],
]);

const groupsWith = (models: string[]): Record<PackGroup, string[]> => ({
  code: [],
  models,
  legion: [],
  rest: [],
  others: [],
});

function store() {
  const put = new Map<string, Uint8Array>();
  return {
    kept: put,
    read: async (md5: string) => pool.get(md5) as Uint8Array,
    put: async (path: string, bytes: Uint8Array) => put.set(path, bytes),
  };
}

test("a pack is its files unpacked, end to end, sent as Brotli", async () => {
  const to = store();
  const list = await makePacks(groupsWith([tank, plane]), sizes, null, to);
  const [pack] = list.models as [GamePack];
  const sent = to.kept.get(`packs/${pack.sha256}.pack.br`) as Uint8Array;
  const bytes = brotliDecompressSync(sent);
  assert.deepEqual(bytes, Buffer.concat([TANK, PLANE]));
  assert.equal(pack.sha256, hash("sha256", bytes));
  assert.deepEqual([pack.size, pack.packed], [bytes.length, sent.length]);
  assert.deepEqual(pack.members[1], [plane, TANK.length, PLANE.length]);
});

test("the list is read by the page as it was made", async () => {
  const packs = await makePacks(groupsWith([tank]), sizes, null, store());
  const list = { ...packs, smaller: {} };
  assert.deepEqual(parsePackList(packListText(list)), list);
});

test("the next version makes a pack of its new files only", async () => {
  const packs = await makePacks(groupsWith([tank]), sizes, null, store());
  const to = store();
  const after = await makePacks(groupsWith([tank, plane]), sizes, { ...packs, smaller: {} }, to);
  assert.equal(to.kept.size, 1);
  assert.deepEqual(
    after.models.map((pack) => pack.members[0]?.[0]),
    [tank, plane],
  );
});

test("a pack that is mostly files the version has not is made anew", () => {
  const members: [string, number, number][] = [
    ["old", 0, 60],
    ["kept", 60, 40],
  ];
  const { reused, rest } = reuse(["kept"], [{ sha256: "s", size: 100, packed: 50, members }]);
  assert.deepEqual([reused, rest], [[], ["kept"]]);
});

test("packs are filled in order up to the limit, empty files left out", () => {
  const files = [5, 5, 0, 1].map((size, i) => ({ md5: String(i), size }));
  assert.deepEqual(runsOf(files, 8), [["0", "1"], ["3"]]);
});

test("a damaged pool file, or one that is gzip in itself, stops the making", () => {
  assert.throws(() => contentOf(plane, gzipSync(TANK)), /damaged/);
  assert.throws(() => contentOf(tank, gzipSync(gzipSync(TANK))), /gzip file itself/);
});
