import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "./testing.ts";
import { unzip, zipEntries } from "./unzip.ts";

// A zip made by the zip program, of a folder with `files`; -0 stores them uncompressed.
function zipOf(files: Record<string, string>, ...flags: string[]): Uint8Array {
  const dir = tempDir();
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  execFileSync("zip", ["-q", "-r", ...flags, "out.zip", ...Object.keys(files)], { cwd: dir });
  return readFileSync(join(dir, "out.zip"));
}

test("a deflated zip's files come out with their folders and bytes", () => {
  const out = tempDir();
  unzip(zipOf({ VERSION: "2026.09.03\n", "build/base/a.txt": "a".repeat(5000) }), out);
  assert.equal(readFileSync(join(out, "VERSION"), "utf8"), "2026.09.03\n");
  assert.equal(readFileSync(join(out, "build", "base", "a.txt"), "utf8"), "a".repeat(5000));
});

test("a stored entry is read as it is", () => {
  const [entry] = zipEntries(zipOf({ "x.txt": "plain" }, "-0"));
  assert.equal(new TextDecoder().decode(entry?.data), "plain");
});

test("bytes that are no zip are refused", () => {
  assert.throws(() => zipEntries(new Uint8Array(100)), /not a zip archive/);
});
