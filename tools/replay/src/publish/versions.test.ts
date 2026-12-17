import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { removeOtherVersions, versionsOf } from "./versions.ts";

const ID = "cbb8086b6cc2a20ac6cf46905768f95d";

// An out root with the given folders made.
function rootWith(...folders: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "versions-"));
  for (const folder of folders) mkdirSync(join(root, folder), { recursive: true });
  return root;
}

const folder = (key: string, id = ID) => `recordings/${id}/2026.09.03/${key}`;

test("a replay's other versions go, the kept one and other replays stay", async () => {
  const other = folder("i8-f3-full-aaaaaaaa", "0".repeat(32));
  const root = rootWith(folder("i8-f3-full-old00000"), folder("i8-f3-full-new00000"), other);
  const removed = await removeOtherVersions(root, ID, folder("i8-f3-full-new00000"));
  assert.deepEqual(removed, [folder("i8-f3-full-old00000")]);
  assert.deepEqual(versionsOf(root, ID), [folder("i8-f3-full-new00000")]);
  assert.deepEqual(versionsOf(root, "0".repeat(32)), [other]);
});

test("a replay with no folder has no versions", () => {
  assert.deepEqual(versionsOf(rootWith(), ID), []);
});
