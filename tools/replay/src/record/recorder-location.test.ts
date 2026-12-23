import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { tempDir } from "../common/testing.ts";
import { buildIn, recorderBuild } from "./recorder-location.ts";

// A recorder release file as scripts/pack-recorder.sh makes one: VERSION and build/.
function releaseFile(dir: string): string {
  const staging = join(dir, "staging");
  mkdirSync(join(staging, "build"), { recursive: true });
  writeFileSync(join(staging, "VERSION"), "2026.09.03\n");
  writeFileSync(join(staging, "build", "spring-headless.js"), "// engine\n");
  const tar = execFileSync("tar", ["--sort=name", "-C", staging, "-cf", "-", "VERSION", "build"]);
  const file = join(dir, "recorder-wasm64.tar.zst");
  writeFileSync(file, zstdCompressSync(tar));
  return file;
}

const noDownload = async (): Promise<Uint8Array> => {
  throw new Error("nothing is downloaded here");
};

test("a build folder is taken as it is, an unpacked release by its build/", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "spring-headless.js"), "");
  assert.equal(buildIn(dir), dir);
  const release = tempDir();
  mkdirSync(join(release, "build"));
  writeFileSync(join(release, "build", "spring-headless.js"), "");
  assert.equal(buildIn(release), join(release, "build"));
});

test("a release file is unpacked once into the cache", async () => {
  const dir = tempDir();
  const cache = join(dir, "cache");
  const file = releaseFile(dir);
  const build = await recorderBuild(file, cache, noDownload);
  assert.equal(readFileSync(join(build, "spring-headless.js"), "utf8"), "// engine\n");
  assert.equal(await recorderBuild(file, cache, noDownload), build);
});

test("a zip of the same files is unpacked as the tar is", async () => {
  const dir = tempDir();
  releaseFile(dir);
  const zip = join(dir, "recorder-wasm64.zip");
  execFileSync("zip", ["-q", "-r", zip, "VERSION", "build"], { cwd: join(dir, "staging") });
  const build = await recorderBuild(zip, join(dir, "cache"), noDownload);
  assert.equal(readFileSync(join(build, "spring-headless.js"), "utf8"), "// engine\n");
});

test("an address is downloaded once, then unpacked", async () => {
  const dir = tempDir();
  const bytes = readFileSync(releaseFile(dir));
  let downloads = 0;
  const download = async () => {
    downloads++;
    return bytes;
  };
  const url = "https://data.example/tools/recorder/k/recorder-wasm64.tar.zst";
  const build = await recorderBuild(url, join(dir, "cache"), download);
  assert.ok(build.endsWith("build"));
  await recorderBuild(url, join(dir, "cache"), download);
  assert.equal(downloads, 1);
});

test("a folder without a recorder is refused, naming it", async () => {
  const dir = tempDir();
  await assert.rejects(recorderBuild(dir, join(dir, "cache"), noDownload), /no recorder in/);
});
