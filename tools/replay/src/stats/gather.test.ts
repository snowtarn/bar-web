import assert from "node:assert/strict";
import { test } from "node:test";
import { type BlockFrame, gather } from "./gather.ts";

async function* noFrames(): AsyncGenerator<BlockFrame> {}

test("no frames is an error", async () => {
  await assert.rejects(gather(noFrames()), /no frames/);
});
