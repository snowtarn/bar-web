import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { copyFile, copyFileSync } from "./copy-file.ts";
import { tempDir } from "./testing.ts";

for (const copy of [copyFile, copyFileSync]) {
  test(`${copy.name} copies over what is there, and a file that is not there is an error`, async () => {
    const dir = tempDir();
    const [from, to] = [join(dir, "from"), join(dir, "to")];
    writeFileSync(from, "new");
    writeFileSync(to, "the old one");
    await copy(from, to);
    assert.equal(readFileSync(to, "utf8"), "new");
    await assert.rejects(async () => copy(join(dir, "none"), to), /ENOENT/);
  });
}
