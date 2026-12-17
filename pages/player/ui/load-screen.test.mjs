import assert from "node:assert/strict";
import { test } from "node:test";
import { withoutStack } from "./load-screen.mjs";

test("a failure is told without its stack, which the log keeps", () => {
  const error = [
    "ERROR while starting",
    "TypeError: Failed to fetch\n    at Pi (sim-worker.mjs:1237:1759)\n    at async self.onmessage (sim-worker.mjs:1238:1003)",
  ];
  assert.deepEqual(withoutStack(error), ["ERROR while starting", "TypeError: Failed to fetch"]);
});
