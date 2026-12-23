import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { checkMemory, type EngineRun, runEngine, startScript } from "./run-engine.ts";

// An engine stand-in: it records the archive cache it found, then writes one that names its
// write-dir, as the engine's ArchiveCache does.
function fakeEngine(dir: string): string {
  const path = join(dir, "spring-headless");
  writeFileSync(
    path,
    `#!/usr/bin/env bash
write_dir=$3
cat "$write_dir/cache/ArchiveCache22.lua" >"$write_dir/../found.txt" 2>/dev/null || echo none >"$write_dir/../found.txt"
mkdir -p "$write_dir/cache"
echo "path = \\"$write_dir/packages/\\"" >"$write_dir/cache/ArchiveCache22.lua"
`,
  );
  chmodSync(path, 0o755);
  return path;
}

function setUp() {
  const dir = tempDir();
  const content = join(dir, "content");
  for (const item of ["pool", "packages", "maps", "rapid"])
    mkdirSync(join(content, item), { recursive: true });
  const play = (out: string, extra: Partial<EngineRun> = {}) =>
    runEngine({
      engine: fakeEngine(dir),
      replay: join(dir, "game.sdfz"),
      out: join(dir, out),
      content,
      settings: {},
      archiveCache: join(dir, "archives"),
      ...extra,
    });
  return { dir, play };
}

test("the archive cache is kept with its write-dir as a placeholder", async () => {
  const { dir, play } = setUp();
  await play("run1");
  assert.equal(readFileSync(join(dir, "run1", "found.txt"), "utf8"), "none\n");
  assert.equal(
    readFileSync(join(dir, "archives", "ArchiveCache22.lua"), "utf8"),
    'path = "@WRITE_DIR@/packages/"\n',
  );
});

test("the next run finds the kept cache with its own write-dir", async () => {
  const { dir, play } = setUp();
  await play("run1");
  await play("run2");
  const found = readFileSync(join(dir, "run2", "found.txt"), "utf8");
  assert.equal(found, `path = "${join(dir, "run2", "write-dir")}/packages/"\n`);
});

test("the start script hosts the replay locally on the given port", () => {
  const script = startScript("/r/game.sdfz", 28452);
  assert.match(script, /DemoFile=\/r\/game\.sdfz;/);
  assert.match(script, /HostPort=28452;/);
});

test("a game of its own has its start script and its files in the write-dir", async () => {
  const { dir, play } = setUp();
  await play("run1", {
    script: (port) => `port ${port}`,
    files: { "LuaUI/Config/replay_config.lua": "return {}" },
  });
  assert.match(readFileSync(join(dir, "run1", "startscript.txt"), "utf8"), /^port \d+$/);
  const config = join(dir, "run1", "write-dir", "LuaUI", "Config", "replay_config.lua");
  assert.equal(readFileSync(config, "utf8"), "return {}");
});

test("a run needs its gigabytes of free memory", () => {
  assert.doesNotThrow(() => checkMemory(8, 9 * 2 ** 30));
  assert.throws(() => checkMemory(8, 7.5 * 2 ** 30), /only 7 GB available, need 8 GB/);
});
