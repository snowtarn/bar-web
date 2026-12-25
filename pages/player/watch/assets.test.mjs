import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { assetIndex, assetReader, previewReader } from "./assets.mjs";

const LIST = {
  files: [
    { path: "objects3d/armpw.s3o", url: "pool/ab/cd.gz", bytes: 10, group: "models" },
    { path: "maps/x.smt", url: "sha256/12/34.gz", bytes: 99, group: "ground" },
  ],
};

test("only the groups asked for are in the index", () => {
  assert.deepEqual([...assetIndex(LIST, ["models"]).keys()], ["objects3d/armpw.s3o"]);
});

test("a file is fetched by its hash and unpacked; a file not listed is null without a request", async () => {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url}`);
    return new Response(gzipSync(Buffer.from("model")));
  };
  const { read, stats } = assetReader(LIST, "http://x/content", { fetchFn });
  assert.equal(new TextDecoder().decode(await read("Objects3D/ARMPW.s3o")), "model");
  assert.equal(await read("maps/x.smt"), null);
  assert.deepEqual(asked, ["http://x/content/pool/ab/cd.gz"]);
  assert.deepEqual(stats, { requests: 1, storedBytes: 10, misses: 1 });
});

test("a file the content store lacks is read from the next data source's store", async () => {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url}`);
    if (`${url}`.startsWith("http://dev/")) return new Response("", { status: 404 });
    return new Response(gzipSync(Buffer.from("model")));
  };
  const fallbacks = ["http://data/content/"];
  const { read } = assetReader(LIST, "http://dev/content", { fetchFn, fallbacks });
  assert.equal(new TextDecoder().decode(await read("objects3d/armpw.s3o")), "model");
  assert.deepEqual(asked, [
    "http://dev/content/pool/ab/cd.gz",
    "http://data/content/pool/ab/cd.gz",
  ]);
});

test("a file the browser has unpacked (Content-Encoding) is not unpacked again", async () => {
  const fetchFn = async () => new Response("model", { headers: { "content-encoding": "gzip" } }); // as fetch gives it: decoded
  const { read } = assetReader(LIST, "http://x/content", { fetchFn });
  assert.equal(new TextDecoder().decode(await read("objects3d/armpw.s3o")), "model");
});

// A reader whose host gives `answers` one after the other, with the waits between them.
function readerOf(answers) {
  const waits = [];
  const fetchFn = async () => answers.shift()();
  const sleep = async (ms) => waits.push(ms);
  const { read } = assetReader(LIST, "http://x/content", { fetchFn, sleep });
  return { waits, read: () => read("objects3d/armpw.s3o") };
}
const broken = () => {
  throw new TypeError("Failed to fetch");
};
const busy = () => new Response("", { status: 503 });
const model = () => new Response(gzipSync(Buffer.from("model")));

test("a file is read again after a broken connection or a host's error", async () => {
  const { read, waits } = readerOf([broken, busy, model]);
  assert.equal(new TextDecoder().decode(await read()), "model");
  assert.deepEqual(waits, [1000, 4000]);
});

test("a file that keeps failing is given up with the last reason", async () => {
  const { read, waits } = readerOf([broken, broken, broken, busy]);
  await assert.rejects(read(), /HTTP 503/);
  assert.equal(waits.length, 3);
});

test("a file the host does not have is not asked for again", async () => {
  const { read, waits } = readerOf([() => new Response("", { status: 404 })]);
  await assert.rejects(read(), /HTTP 404/);
  assert.deepEqual(waits, []);
});

const TEXTURES = {
  files: [
    { path: "unittextures/arm_color.dds", url: "pool/0e/ed.gz", bytes: 4_051_132, group: "models" },
    { path: "unittextures/xmasball.dds", url: "pool/38/ba.gz", bytes: 120, group: "models" },
  ],
};

test("a large texture's preview is read from its place beside the store's files", async () => {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url}`);
    return new Response(gzipSync(Buffer.from("small")));
  };
  const { read, stats } = previewReader(TEXTURES, "http://x/content", { fetchFn });
  assert.equal(new TextDecoder().decode(await read("UnitTextures/arm_color.dds")), "small");
  assert.equal(await read("unittextures/xmasball.dds"), null);
  assert.equal(await read("unittextures/unlisted.dds"), null);
  assert.deepEqual(asked, ["http://x/content/preview/512/pool/0e/ed.gz"]);
  assert.deepEqual(stats, { requests: 1, failed: 0 });
});

test("a preview that cannot be fetched is null, and counted", async () => {
  const fetchFn = async () => new Response("", { status: 404 });
  const { read, stats } = previewReader(TEXTURES, "http://x/content", { fetchFn });
  assert.equal(await read("unittextures/arm_color.dds"), null);
  assert.deepEqual(stats, { requests: 1, failed: 1 });
});
