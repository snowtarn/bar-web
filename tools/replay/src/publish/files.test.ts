import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listFiles } from "./files.ts";

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "files-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("files are listed by path with size and hash", async () => {
  const dir = folder({ "b/x.bin": "hello", "a.json": "{}" });
  const files = await listFiles(dir);
  assert.deepEqual(
    files.map((f) => [f.path, f.bytes]),
    [
      ["a.json", 2],
      ["b/x.bin", 5],
    ],
  );
  assert.equal(
    files[1]?.sha256,
    "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
  );
});

test("a skipped file is not listed", async () => {
  const dir = folder({ "manifest.json": "{}", "a.bin": "x" });
  const files = await listFiles(dir, (p) => p === "manifest.json");
  assert.deepEqual(
    files.map((f) => f.path),
    ["a.bin"],
  );
});

test("a folder of more files than the process may open is listed", () => {
  const dir = folder(Object.fromEntries([...Array(400).keys()].map((i) => [`c/${i}.bin`, "x"])));
  const files = new URL("./files.ts", import.meta.url).pathname;
  const script = `const { listFiles } = await import(${JSON.stringify(files)});
    console.log((await listFiles(${JSON.stringify(dir)})).length);`;
  const run = spawnSync(
    "bash",
    ["-c", 'ulimit -n 128 && exec "$0" --input-type=module -e "$1"', process.execPath, script],
    { encoding: "utf8" },
  );
  assert.equal(run.stderr, "");
  assert.equal(run.stdout.trim(), "400");
});
