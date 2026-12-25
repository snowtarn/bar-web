import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { readOpened, traceScript } from "./opened.ts";
import { hasLegion, TRACE_SETUPS } from "./setups.ts";

test("a file is opened by a skirmish, or by one with Legion, whichever of them opened it", () => {
  const work = tempDir();
  for (const { name } of TRACE_SETUPS)
    writeFileSync(join(work, `${name}.opened.txt`), `common\n${name}\ncommon\n`);
  const { skirmish, legion } = readOpened(work);
  assert.deepEqual([...skirmish].sort(), ["barb", "common", "land", "sea"]);
  assert.deepEqual([...legion].sort(), ["common", "legion"]);
});

test("the traced skirmishes differ in map and AI, and one has Legion", () => {
  const maps = new Set(TRACE_SETUPS.map((s) => s.map.fileName));
  const ais = new Set(TRACE_SETUPS.flatMap((s) => s.ais.map((ai) => ai.ai)));
  assert.equal(maps.size, 3);
  assert.deepEqual([...ais].sort(), ["BARb", "SimpleAI"]);
  assert.equal(TRACE_SETUPS.filter(hasLegion).length, 1);
});

test("a traced skirmish is the page's own, on the port of its run", () => {
  const [setup] = TRACE_SETUPS;
  assert.ok(setup);
  const script = traceScript("BAR 1", setup, 28500);
  assert.match(script, /hostport=28500;/);
  assert.match(script, /gametype=BAR 1;/);
  assert.match(script, /spectator=1/);
});

test("the tracer notes the pool files that are opened, and nothing else", () => {
  const dir = tempDir();
  const md5 = "ab".repeat(16);
  mkdirSync(join(dir, "pool", "ab"), { recursive: true });
  const poolFile = join(dir, "pool", "ab", `${md5.slice(2)}.gz`);
  for (const file of [poolFile, join(dir, "other")]) writeFileSync(file, "");
  const opens = [poolFile, join(dir, "other")].map((f) => `fs.openSync(${JSON.stringify(f)})`);
  const trace = join(dir, "trace");
  const tracer = join(import.meta.dirname, "trace-opens.mjs");
  const code = `const fs = require("node:fs"); ${opens.join(";")}`;
  const { status } = spawnSync(process.execPath, ["--import", tracer, "-e", code], {
    env: { ...process.env, TRACE_OPENS: trace },
  });
  assert.equal(status, 0);
  assert.equal(readFileSync(trace, "utf8"), `${md5}\n`);
});
