import assert from "node:assert/strict";
import { test } from "node:test";
import { helperSummary } from "./helper-summary.mjs";

// A helper that records what it is told and never terminates (it has no terminate()).
const fakeHelper = () => ({
  sent: [],
  postMessage(message) {
    this.sent.push(message);
  },
});

test("the summary is asked for with a stop request, and returned when it comes", async () => {
  const helper = fakeHelper();
  const summary = await helperSummary(helper, Promise.resolve({ requests: 3 }), 1000);
  assert.deepEqual(summary, { requests: 3 });
  assert.deepEqual(helper.sent, [{ stop: true }]);
});

test("a helper that does not answer in time gives no summary", async () => {
  assert.equal(await helperSummary(fakeHelper(), new Promise(() => {}), 5), null);
});
