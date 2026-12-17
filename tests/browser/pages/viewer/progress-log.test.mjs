import assert from "node:assert/strict";
import { test } from "node:test";
import { createProgressLog } from "./progress-log.mjs";

test("the progress log keeps the first frame's time and a sample per interval", () => {
  const progress = createProgressLog(1000);
  progress.add(0, 100); // still loading
  progress.add(1, 2000);
  progress.add(20, 2500);
  progress.add(40, 3000);
  assert.deepEqual(progress.log, {
    firstFrameMs: 2000,
    intervalMs: 1000,
    samples: [
      [2000, 1],
      [3000, 40],
    ],
  });
});
