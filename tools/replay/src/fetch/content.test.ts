import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { fetchContent } from "./content.ts";

// A pr-downloader stand-in that writes its arguments to `calls`.
function fakePrDownloader(dir: string): string {
  const path = join(dir, "pr-downloader");
  writeFileSync(path, `#!/usr/bin/env bash\necho "$*" >>"${join(dir, "calls")}"\n`);
  chmodSync(path, 0o755);
  return path;
}

test("a game or a map is fetched with pr-downloader once", () => {
  const dir = tempDir();
  process.env.PR_DOWNLOADER = fakePrDownloader(dir);
  const content = join(dir, "content");
  fetchContent(content, "map", "Map A");
  fetchContent(content, "map", "Map A");
  fetchContent(content, "game", "Game 1");
  const calls = readFileSync(join(dir, "calls"), "utf8").trim().split("\n");
  assert.deepEqual(calls, [
    `--filesystem-writepath ${content} --download-map Map A`,
    `--filesystem-writepath ${content} --download-game Game 1`,
  ]);
  delete process.env.PR_DOWNLOADER;
});
