import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { readDds } from "../../../../renderer/ts/assets/src/dds.ts";
import { buildDds } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { tempDir } from "../common/testing.ts";
import { addPreviews, PREVIEWS_GROUP, previewOf, storePreviews } from "./previews.ts";
import { DryRun, FolderStore } from "./store.ts";

const REC = "recordings/r/2026.09.03/k";
const COLOUR = "pool/f1/ea8c.gz";
const PREVIEW = `preview/512/${COLOUR}`;

// A 2048-texel BC1 texture with every level.
function texture(): Uint8Array {
  let bytes = 0;
  let levels = 0;
  for (let side = 2048; side >= 1; side >>= 1, levels++) bytes += Math.max(1, side / 4) ** 2 * 8;
  return buildDds({ format: "DXT1", width: 2048, height: 2048, mips: levels, dataBytes: bytes });
}

// An asset set of one large unit texture and one small one.
const SET = {
  game: "g",
  map: "m",
  files: [
    { path: "unittextures/cor_color.dds", url: COLOUR, bytes: 5_612_276, group: "models" },
    { path: "unittextures/xmasball.dds", url: "pool/38/ba.gz", bytes: 120, group: "models" },
  ],
};

function write(root: string, path: string, bytes: Uint8Array | string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}

// An out root with the texture in its content folder and a recording that lists it.
function outRoot(): string {
  const root = tempDir();
  write(root, `content/${COLOUR}`, gzipSync(texture()));
  write(root, `${REC}/assets.json`, JSON.stringify(SET));
  const published = {
    key: { options: { tiers: ["full"] } },
    replay: {},
    summary: {},
    tiers: { full: "./" },
    files: [],
    content: [],
  };
  write(root, `${REC}/publish.json`, JSON.stringify(published));
  return root;
}

test("a large texture's preview is made beside it: its levels from 512 texels down, gzipped", async () => {
  const root = outRoot();
  const entries = await storePreviews(new FolderStore(root), SET);
  assert.deepEqual(
    entries.map((e) => [e.path, e.group]),
    [[PREVIEW, PREVIEWS_GROUP]],
  );
  const preview = readDds(new Uint8Array(gunzipSync(readFileSync(join(root, "content", PREVIEW)))));
  assert.equal(preview.width, 512);
});

test("a preview already there is kept as it is", async () => {
  const root = outRoot();
  write(root, `content/${PREVIEW}`, "kept");
  const [entry] = await storePreviews(new FolderStore(root), SET);
  assert.equal(readFileSync(join(root, "content", PREVIEW), "utf8"), "kept");
  assert.equal(entry?.bytes, 4);
});

test("a texture missing from the content folder is an error", async () => {
  const root = tempDir();
  await assert.rejects(storePreviews(new FolderStore(root), SET), /no content\/pool\/f1\/ea8c.gz/);
});

test("a published recording's previews are made and named in its publish manifest, once", async () => {
  const root = outRoot();
  const store = new FolderStore(root);
  assert.equal(await addPreviews(store, REC), 1);
  const published = JSON.parse(readFileSync(join(root, REC, "publish.json"), "utf8"));
  assert.deepEqual(
    published.content.map((c: { path: string }) => c.path),
    [PREVIEW],
  );
  assert.equal(await addPreviews(store, REC), 0);
});

test("a dry run writes nothing", async () => {
  const root = outRoot();
  const said: string[] = [];
  await addPreviews(new DryRun(new FolderStore(root), (l) => said.push(l)), REC);
  assert.equal(said.length, 2); // the preview and the publish manifest
  assert.deepEqual(JSON.parse(readFileSync(join(root, REC, "publish.json"), "utf8")).content, []);
});

test("a preview is the texture's levels from 512 texels down, as they are", () => {
  const original = texture();
  const preview = readDds(previewOf(original));
  assert.equal(preview.width, 512);
  assert.equal(preview.levels.length, 10);
  const from = readDds(original).levels[2];
  const at = preview.levels[0];
  assert.ok(from && at);
  assert.deepEqual(
    previewOf(original).subarray(at.offset, at.offset + at.byteLength),
    original.subarray(from.offset, from.offset + from.byteLength),
  );
});

test("a file that is not a DDS texture is its own preview", () => {
  const bytes = new TextEncoder().encode("not a texture");
  assert.equal(previewOf(bytes), bytes);
});
