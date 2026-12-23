import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { tryPatches } from "./patches.mjs";

const dir = mkdtempSync(join(tmpdir(), "drift-"));
after(() => rmSync(dir, { recursive: true }));

const git = (...args) =>
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    encoding: "utf8",
  });

// A patch that turns the line `from` of a.txt into `to`.
function patch(name, from, to) {
  const path = join(dir, name);
  writeFileSync(
    path,
    `diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-${from}\n+${to}\n`,
  );
  return path;
}

git("init", "--quiet");
writeFileSync(join(dir, "a.txt"), "one\n");
git("add", "a.txt");
git("commit", "--quiet", "-m", "one");

const states = (...patches) => tryPatches(dir, "HEAD", patches).map(([, state]) => state);

test("patches apply one on top of the other", () => {
  const result = states(patch("1", "one", "two"), patch("2", "two", "three"));
  assert.deepEqual(result, ["applies", "applies"]);
});

test("a failing patch is named with its place, and the next is not tried", () => {
  const result = states(patch("3", "other", "two"), patch("4", "two", "three"));
  assert.deepEqual(result, ["fails at a.txt:1", "not tried"]);
});
