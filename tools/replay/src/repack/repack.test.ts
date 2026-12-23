import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { StreamDecoder } from "../../../../renderer/ts/stream/src/decode/decoder.ts";
import { tempDir } from "../common/testing.ts";
import { FileSource } from "../encode/file-source.ts";
import { listFiles } from "../publish/files.ts";
import { defaultOptions, type PublishKey } from "../publish/key.ts";
import {
  buildManifest,
  PUBLISH_MANIFEST,
  type PublishedManifest,
} from "../publish/publish-manifest.ts";
import { smallStream } from "../testing/small-stream.ts";
import { repack } from "./repack.ts";

const KEY: PublishKey = {
  replay: "r",
  engineVersion: "e",
  gameVersion: "g",
  formatVersion: 5,
  interfaceVersion: 13,
  options: defaultOptions(),
  layoutVersion: 1,
  sideFilesVersion: 4,
  recordingVersion: 1,
};
const CONTENT = [{ path: "pool/01/a.gz", bytes: 3, sha256: "a", group: "models" }];
const SIDE_FILES = ["assets.json", "stats.json", "cursors/index.json", "thumbnail.png"];

function write(dir: string, name: string, bytes: Uint8Array | string): void {
  mkdirSync(dirname(join(dir, name)), { recursive: true });
  writeFileSync(join(dir, name), bytes);
}

/** The small recording published in format 6, with side files and a smaller tier. */
async function published(): Promise<string> {
  const dir = tempDir();
  const assets = { file: "assets.json", bytes: 11, sha256: "of the assets" };
  const source = await smallStream({ assets });
  for (const [name, bytes] of source.files) write(dir, name, bytes);
  write(dir, "manifest.json", JSON.stringify(await source.manifest()));
  for (const name of [...SIDE_FILES, "manifest.f5.json", "thin/manifest.json"])
    write(dir, name, `the ${name}`);
  const summary = { map: "m" } as PublishedManifest["summary"];
  const replay = { id: "r", fileName: "r.sdfz", sha256: "0", map: "m" };
  const files = await listFiles(dir);
  write(
    dir,
    PUBLISH_MANIFEST,
    JSON.stringify(buildManifest({ key: KEY, replay, summary, files, content: CONTENT })),
  );
  return dir;
}

test("the replay is in format 7, in the folder of its key, with its side files as they were", async () => {
  const from = await published();
  const root = tempDir();
  const { folder, index, published: made } = await repack(from, root);
  assert.match(folder, /^recordings\/r\/e\/i13-f7-full-[0-9a-f]{8}$/);
  assert.equal(index.assets?.sha256, "of the assets");
  for (const name of SIDE_FILES)
    assert.equal(readFileSync(join(root, folder, name), "utf8"), `the ${name}`);
  assert.deepEqual(made.content, CONTENT);
  assert.deepEqual(made.tiers, { full: "./" });
  const names = made.files.map((f) => f.path);
  assert.ok(names.includes("chunks/000000.bin"));
  assert.ok(!names.some((n) => /^(thin|header|manifest\.f5)/.test(n)));
});

test("the player plays it", async () => {
  const root = tempDir();
  const { folder } = await repack(await published(), root);
  const decoder = await StreamDecoder.open(new FileSource(join(root, folder)));
  let frames = 0;
  while (await decoder.next()) frames++;
  assert.equal(frames, 12);
});

test("a side file that is not the published one is refused", async () => {
  const from = await published();
  write(from, "stats.json", "another");
  await assert.rejects(repack(from, tempDir()), /not the file that was published/);
});
