import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { put, readEntry, storeUrl } from "./store.ts";

test("a file is stored gzipped under its SHA-256 and reads back", async () => {
  const dir = mkdtempSync(join(tmpdir(), "store-"));
  try {
    const bytes = new TextEncoder().encode("abc");
    const stored = await put(dir, bytes);
    assert.equal(
      stored.url,
      "sha256/ba/ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad.gz",
    );
    assert.equal(storeUrl(bytes), stored.url);
    assert.deepEqual(new Uint8Array(readEntry(stored.url, "/nowhere", dir)), bytes);
    assert.deepEqual(await put(dir, bytes), stored);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
