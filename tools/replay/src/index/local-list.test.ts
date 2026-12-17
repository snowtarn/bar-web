import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { filesOf } from "./list.ts";
import { LIST_HEAD, writeLocalList } from "./local-list.ts";
import { madeUpEntries } from "./made-up-entries.ts";

function withFolder(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "local-list-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("the head and every file it names are written", () => {
  withFolder((dir) => {
    const head = writeLocalList(dir, madeUpEntries(300), "x");
    assert.deepEqual(JSON.parse(readFileSync(join(dir, LIST_HEAD), "utf8")), head);
    for (const file of filesOf(head)) assert.ok(existsSync(join(dir, file)), file);
  });
});

test("files the new head no longer names are removed, the others kept", () => {
  withFolder((dir) => {
    const entries = madeUpEntries(300);
    const before = writeLocalList(dir, entries, "x");
    const after = writeLocalList(dir, entries.slice(1), "x");
    const kept = new Set(filesOf(after));
    const dropped = filesOf(before).filter((f) => !kept.has(f));
    assert.ok(dropped.length > 0);
    for (const file of dropped) assert.ok(!existsSync(join(dir, file)), file);
    for (const file of kept) assert.ok(existsSync(join(dir, file)), file);
  });
});
