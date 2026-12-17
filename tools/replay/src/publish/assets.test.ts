import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { AssetSet } from "../encode/asset-set.ts";
import { publishContent, putOnce, withoutGroups } from "./assets.ts";

function temp(): string {
  return mkdtempSync(join(tmpdir(), "assets-"));
}

function write(dir: string, path: string, text: string) {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
}

const entry = (url: string, group: string) => ({ path: url, url, bytes: 3, group });

test("a file already there is not copied again", async () => {
  const dir = temp();
  write(dir, "a/x", "abc");
  assert.equal(await putOnce(join(dir, "a/x"), join(dir, "b/x")), true);
  assert.equal(await putOnce(join(dir, "a/x"), join(dir, "b/x")), false);
});

test("a file of another size under the same name is an error", async () => {
  const dir = temp();
  write(dir, "a/x", "abc");
  write(dir, "b/x", "abcd");
  await assert.rejects(putOnce(join(dir, "a/x"), join(dir, "b/x")), /bytes/);
});

test("pool files and derived files come from their own sources", async () => {
  const pool = temp();
  const store = temp();
  const root = temp();
  write(pool, "pool/ab/abc.gz", "pool");
  write(store, "sha256/cd/cde.gz", "store");
  const set: AssetSet = {
    game: "g",
    map: "m",
    files: [entry("pool/ab/abc.gz", "models"), entry("sha256/cd/cde.gz", "map")],
  };
  const { entries, added } = await publishContent(set, { pool, store }, root);
  assert.equal(readFileSync(join(root, "content/pool/ab/abc.gz"), "utf8"), "pool");
  assert.equal(existsSync(join(root, "content/sha256/cd/cde.gz")), true);
  assert.deepEqual(
    entries.map((e) => [e.path, e.bytes, e.group]),
    [
      ["pool/ab/abc.gz", 4, "models"],
      ["sha256/cd/cde.gz", 5, "map"],
    ],
  );
  assert.equal(added.length, 2);
  assert.equal((await publishContent(set, { pool, store }, root)).added.length, 0);
});

test("groups can be left out", () => {
  const set: AssetSet = {
    game: "g",
    map: "m",
    files: [entry("a", "models"), entry("b", "ground")],
  };
  assert.deepEqual(
    withoutGroups(set, ["ground"]).files.map((f) => f.url),
    ["a"],
  );
});
