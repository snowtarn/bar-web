import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkAt, earlyFiles, fetchEarly } from "./early-fetch.mjs";

// A made-up manifest: three chunks of 240 frames.
const MANIFEST = {
  frames: { first: 0, perSecond: 30 },
  header: { file: "header.bin.br", sha256: "h" },
  chunks: [0, 240, 480].map((firstFrame, i) => ({
    file: `chunks/00000${i}.bin.br`,
    sha256: `c${i}`,
    firstFrame,
  })),
};
const REC = new URL("http://site/recordings/a/e/k/");

test("the chunk holding a frame", () => {
  assert.equal(chunkAt(MANIFEST, 0).sha256, "c0");
  assert.equal(chunkAt(MANIFEST, 479).sha256, "c1");
  assert.equal(chunkAt(MANIFEST, 9999).sha256, "c2");
});

test("the header and the first chunk, with their hashes as the decoder asks", () => {
  assert.deepEqual(earlyFiles(MANIFEST, REC, new URLSearchParams()), [
    "http://site/recordings/a/e/k/header.bin.br?sha256=h",
    "http://site/recordings/a/e/k/chunks/000000.bin.br?sha256=c0",
  ]);
});

test("the map's coarse heights beside the header, when the recording names height files", () => {
  const heights = { coarse: { file: "../../../../content/c.br", sha256: "hc" } };
  assert.deepEqual(earlyFiles({ ...MANIFEST, heights }, REC, new URLSearchParams()), [
    "http://site/recordings/a/e/k/header.bin.br?sha256=h",
    "http://site/content/c.br?sha256=hc",
    "http://site/recordings/a/e/k/chunks/000000.bin.br?sha256=c0",
  ]);
});

test("a share link's time starts in its chunk", () => {
  const files = earlyFiles(MANIFEST, REC, new URLSearchParams("t=0:10"));
  assert.equal(files[1], "http://site/recordings/a/e/k/chunks/000001.bin.br?sha256=c1");
});

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";
const HERE = `http://site/replays/watch/${ID}?t=0:10`;
const DETAILS = {
  id: ID,
  ahead: [
    { kind: "recording", url: `../recordings/${ID}/e/k/manifest.json`, bytes: 1 },
    { kind: "assets", url: "maps/m.minimap.br", bytes: 1 },
  ],
};

// A fetch that answers the details file and the manifest, and records what was asked.
function site(details) {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(`${url}`);
    const body = `${url}`.includes("/replays/") ? details : MANIFEST;
    return {
      ok: !`${url}`.endsWith("site.json"),
      json: async () => body,
      blob: async () => new Blob([]),
    };
  };
  return { asked, fetchFn };
}

test("the details file first, then the manifest, its files and the minimap", async () => {
  const { asked, fetchFn } = site(DETAILS);
  await fetchEarly(new URLSearchParams("t=0:10"), HERE, fetchFn);
  const rec = `http://site/recordings/${ID}/e/k/`;
  assert.deepEqual(asked, [
    "http://site/site.json",
    `http://site/replays/${ID}.json`,
    "http://site/replays/maps/m.minimap.br",
    `${rec}manifest.json`,
    `${rec}header.bin.br?sha256=h`,
    `${rec}chunks/000001.bin.br?sha256=c1`,
  ]);
});

test("nothing is fetched early for a replay the site rule refuses", async () => {
  const evil = {
    id: ID,
    ahead: [{ kind: "recording", url: "https://evil.example/r/manifest.json" }],
  };
  const { asked, fetchFn } = site(evil);
  await fetchEarly(new URLSearchParams(), `http://site/replays/watch/${"1".repeat(32)}`, fetchFn);
  assert.deepEqual(asked, ["http://site/site.json", `http://site/replays/${"1".repeat(32)}.json`]);
});
