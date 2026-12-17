import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  InterfaceReader,
  newPlaybackState,
} from "../../../../renderer/ts/scene/src/reader/interface-reader.ts";
import { writePausedStatus } from "./paused-status.ts";

const FIXTURE = new URL(
  "../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

test("a dumped block reads as paused at its frame, at speed 1, in the first epoch", () => {
  const block = new Uint8Array(readFileSync(FIXTURE));
  writePausedStatus(block, 11652);
  const status = newPlaybackState();
  assert.ok(new InterfaceReader(block.buffer, 0).readPlayback(status));
  assert.equal(status.frame, 11652);
  assert.equal(status.paused, true);
  assert.equal(status.speedFactor, 1);
  assert.equal(status.epoch, 1);
});
