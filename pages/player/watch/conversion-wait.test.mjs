import assert from "node:assert/strict";
import { test } from "node:test";
import { askAgainAfter, untilConverted } from "./conversion-wait.mjs";

const waiting = (n) => ({ state: "waiting", n, waitedMs: 0, expectedMs: 1000, answeredAt: 0 });

// Asks with `answers` in turn; what was shown on the way.
async function run(first, answers) {
  const shown = [];
  const end = await untilConverted(first, {
    ask: async () => answers.shift(),
    show: ({ n }) => shown.push(n),
    pause: async () => {},
  });
  return { shown, end: end.state };
}

test("the page asks until the replay is ready", async () => {
  const answers = [waiting(2), { state: "ready" }];
  assert.deepEqual(await run(waiting(1), answers), { shown: [1, 2], end: "ready" });
});

test("an answer that did not come changes nothing", async () => {
  const answers = [null, { state: "ready" }];
  assert.deepEqual(await run(waiting(1), answers), { shown: [1, 1], end: "ready" });
});

test("a request that is too old ends the wait", async () => {
  assert.deepEqual(await run(waiting(1), [{ state: "none" }]), { shown: [1], end: "none" });
});

test("a failed conversion ends the wait", async () => {
  assert.deepEqual(await run(waiting(1), [{ state: "failed" }]), { shown: [1], end: "failed" });
});

test("a hidden page and a late replay are asked about less often", () => {
  const often = askAgainAfter(waiting(1), { hidden: false, now: 0 });
  assert.equal(often, 20_000);
  assert.ok(askAgainAfter(waiting(1), { hidden: true, now: 0 }) > often);
  assert.ok(askAgainAfter(waiting(1), { hidden: false, now: 5000 }) > often);
});
