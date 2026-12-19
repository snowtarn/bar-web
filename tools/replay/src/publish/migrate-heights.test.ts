import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { brotliCompressSync } from "node:zlib";
import { StreamDecoder } from "../../../../renderer/ts/stream/src/decode/decoder.ts";
import { baseHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { recording } from "../../../../renderer/ts/stream/src/testing/recording.ts";
import type { TerrainPatch } from "../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import { tempDir } from "../common/testing.ts";
import { FileSource } from "../encode/file-source.ts";
import { rootOfConfig } from "./cli/migrate-heights.ts";
import {
  BACKUP_MANIFEST,
  indexedRecordings,
  migrateHeights,
  recordingsOf,
  rollBack,
} from "./migrate-heights.ts";
import { DryRun, FolderStore } from "./store.ts";

const REC = "recordings/r/2026.09.03/k";

// A crater at frame 105: the middle column of the fixture's 3 x 2 heightmap lowered to -5.
const crater = (n: number): TerrainPatch[] =>
  n === 105
    ? [{ x1: 1, z1: 0, x2: 1, z2: 1, heights: new Uint32Array(Float32Array.of(-5, -5).buffer) }]
    : [];

// The test recording as a published folder of format version 5 under an out root: its files
// stored with Brotli, a publish manifest of one tier.
async function published(): Promise<string> {
  const root = tempDir();
  const source = recording(12, 4, undefined, undefined, crater);
  const manifest = await source.manifest();
  const stored = (name: string) => `${name}.br`;
  const rename = <F extends { file: string }>(f: F): F => ({ ...f, file: stored(f.file) });
  for (const [name, bytes] of source.files) {
    const path = join(root, REC, stored(name));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, brotliCompressSync(bytes));
  }
  const old: Manifest = {
    ...manifest,
    formatVersion: 5,
    encoding: "br",
    compressor: "brotli-5",
    header: rename(manifest.header),
    chunks: manifest.chunks.map((c) => ({
      ...rename(c),
      tracks: Object.fromEntries(Object.entries(c.tracks ?? {}).map(([k, f]) => [k, rename(f)])),
    })),
  };
  writeFileSync(join(root, REC, "manifest.json"), JSON.stringify(old));
  writeFileSync(join(root, REC, "publish.json"), JSON.stringify(publishManifest()));
  return root;
}

function publishManifest() {
  return {
    key: { options: { tiers: ["full"] } },
    tiers: { full: "./" },
    replay: { id: "r" },
    summary: {},
    files: [{ path: "manifest.json", bytes: 1, sha256: "old" }],
    content: [],
  };
}

const readManifest = (root: string, name = "manifest.json") =>
  JSON.parse(readFileSync(join(root, REC, name), "utf8")) as Manifest;

// Writes a patch's heights into a heightmap `width` vertices across.
function writePatch(heights: Float32Array, width: number, p: TerrainPatch): void {
  const values = new Float32Array(p.heights.buffer);
  let i = 0;
  for (let z = p.z1; z <= p.z2; z++)
    for (let x = p.x1; x <= p.x2; x++) heights[z * width + x] = values[i++] as number;
}

// The heightmap at `frame` (to the millimetre), as a player has it once it has the full heights.
async function groundAt(root: string, frame: number): Promise<number[]> {
  const decoder = await StreamDecoder.open(new FileSource(join(root, REC)));
  await decoder.loadFullHeights();
  const swap = await decoder.swapHeights(-1);
  const base = swap?.heights ?? baseHeights(decoder.opened().base)?.heights;
  const heights = new Float32Array(Uint32Array.from(base ?? []).buffer);
  for (const p of (await decoder.seek(frame)).terrain.patches) writePatch(heights, 3, p);
  return [...heights].map((h) => Math.round(h * 1000) / 1000);
}

test("a recording moves to a header without heights and the map's height files", async () => {
  const root = await published();
  assert.equal(await migrateHeights(new FolderStore(root), REC), true);
  const m = readManifest(root);
  assert.equal(m.formatVersion, 6);
  assert.equal(m.header.file, "header.f6.bin.br");
  assert.match(m.heights?.full.file ?? "", /^\.\.\/\.\.\/\.\.\/\.\.\/content\/sha256\/..\/.+\.br$/);
  assert.ok(existsSync(join(root, REC, m.heights?.coarse.file ?? "")));
  assert.ok(existsSync(join(root, REC, "header.bin.br")), "the old header stays");
  assert.equal(readManifest(root, BACKUP_MANIFEST).formatVersion, 5);
});

test("the moved recording plays its ground over the full heights", async () => {
  const root = await published();
  await migrateHeights(new FolderStore(root), REC);
  assert.deepEqual(await groundAt(root, 110), [-10, -5, 20, 30, -5, 50]);
  assert.deepEqual(await groundAt(root, 102), [-10, 4, 20, 30, 24, 50]);
});

test("the publish manifest lists the new files and the height files as content", async () => {
  const root = await published();
  await migrateHeights(new FolderStore(root), REC);
  const p = JSON.parse(readFileSync(join(root, REC, "publish.json"), "utf8"));
  const paths = p.files.map((f: { path: string }) => f.path);
  assert.deepEqual(paths, ["header.f6.bin.br", BACKUP_MANIFEST, "manifest.json"]);
  assert.deepEqual(
    p.content.map((c: { group: string }) => c.group),
    ["heights", "heights"],
  );
});

test("a recording moved already is left as it is", async () => {
  const root = await published();
  await migrateHeights(new FolderStore(root), REC);
  assert.equal(await migrateHeights(new FolderStore(root), REC), false);
});

test("a roll back puts the old manifest back, which names the old header", async () => {
  const root = await published();
  await migrateHeights(new FolderStore(root), REC);
  assert.equal(await rollBack(new FolderStore(root), REC), true);
  assert.equal(readManifest(root).formatVersion, 5);
  assert.deepEqual(await groundAt(root, 110), [-10, -5, 20, 30, -5, 50]);
});

test("a dry run writes nothing and says what it would write", async () => {
  const root = await published();
  const said: string[] = [];
  await migrateHeights(new DryRun(new FolderStore(root), (line) => said.push(line)), REC);
  assert.equal(readManifest(root).formatVersion, 5);
  assert.ok(said.some((line) => line.startsWith(`would write ${REC}/manifest.json`)));
});

test("every recording the replay index lists", async () => {
  const root = tempDir();
  mkdirSync(join(root, "replays"));
  const rec = `../${REC}/`;
  writeFileSync(join(root, "replays", "index.json"), JSON.stringify({ replays: [{ rec }] }));
  assert.deepEqual(await indexedRecordings(new FolderStore(root)), [REC]);
});

test("a replay's recordings are picked by its id; an id without one is an error", () => {
  const all = ["recordings/aa/e/k1", "recordings/aa/e/k2", "recordings/bb/e/k"];
  assert.deepEqual(recordingsOf(all, ["aa"]), ["recordings/aa/e/k1", "recordings/aa/e/k2"]);
  assert.throws(() => recordingsOf(all, ["cc"]), /replay cc/);
});

test("the jobs' upload file names the bucket as a root", () => {
  const where = rootOfConfig({ endpoint: "https://a.r2", bucket: "data", prefix: "" });
  assert.deepEqual(where, { root: "s3://data/", endpoint: "https://a.r2", region: "auto" });
});
