import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../common/testing.ts";
import { recordedDemo } from "./make.ts";

test("the replay the engine recorded is found by its folder", () => {
  const writeDir = tempDir();
  mkdirSync(join(writeDir, "demos"));
  writeFileSync(join(writeDir, "demos", "game.sdfz"), "");
  assert.equal(recordedDemo(writeDir), join(writeDir, "demos", "game.sdfz"));
});

test("a run that recorded nothing is refused", () => {
  assert.throws(() => recordedDemo(tempDir()), /0 replays in/);
});
