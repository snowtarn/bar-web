import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "./testing.ts";
import { tarEntries, untar } from "./untar.ts";

// A tar of `files` as GNU tar writes it (sorted, no owners), from a folder made for it.
function tarOf(files: Record<string, string>): Uint8Array {
  const dir = tempDir();
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  const names = Object.keys(files).map((p) => p.split("/")[0] as string);
  return execFileSync("tar", [
    "--sort=name",
    "--owner=0",
    "--group=0",
    "-C",
    dir,
    "-cf",
    "-",
    ...new Set(names),
  ]);
}

test("a tar's files come out with their folders and bytes", () => {
  const out = tempDir();
  untar(tarOf({ VERSION: "2026.09.03\n", "build/base/a.sdz": "pk" }), out);
  assert.equal(readFileSync(join(out, "VERSION"), "utf8"), "2026.09.03\n");
  assert.equal(readFileSync(join(out, "build", "base", "a.sdz"), "utf8"), "pk");
});

test("a name longer than the header holds comes through GNU's long name entry", () => {
  const long = `build/${"d".repeat(120)}/file.txt`;
  const entries = tarEntries(tarOf({ [long]: "x" }));
  assert.ok(entries.some((e) => e.path === long && e.kind === "file"));
});

// One ustar header block for `name` with `type` and no data.
function header(name: string, type: string): Uint8Array {
  const block = new Uint8Array(512);
  block.set(new TextEncoder().encode(name), 0);
  block.set(new TextEncoder().encode("00000000000\0"), 124);
  block[156] = type.charCodeAt(0);
  return block;
}

test("an entry that would leave the folder is refused", () => {
  const archive = new Uint8Array([...header("../evil.txt", "0"), ...new Uint8Array(1024)]);
  assert.throws(() => untar(archive, tempDir()), /outside the folder/);
});

test("a link is a kind of entry it does not take", () => {
  const archive = new Uint8Array([...header("link", "2"), ...new Uint8Array(1024)]);
  assert.throws(() => tarEntries(archive), /type '2' is not taken/);
});
