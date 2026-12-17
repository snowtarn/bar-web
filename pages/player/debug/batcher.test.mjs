import assert from "node:assert/strict";
import { test } from "node:test";
import { Batcher, serialise } from "./batcher.mjs";
import { BoundedQueue } from "./queue.mjs";

// A batcher whose timer fires when the test says, over a sender that records what it is given.
function setup({ result = { ok: true, status: 204 }, ...options } = {}) {
  const sent = [];
  const last = [];
  const timers = [];
  const sender = {
    send: async (text) => {
      sent.push(text);
      return result;
    },
    last: (text) => last.push(text),
  };
  const batcher = new Batcher(sender, { schedule: (fn) => timers.push(fn), ...options });
  const fire = async () => {
    await timers.shift()?.();
    await Promise.resolve();
  };
  return { batcher, sent, last, timers, fire };
}

const lines = (text) =>
  text
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

test("entries added in a burst go out as one batch, after the interval", async () => {
  const { batcher, sent, timers, fire } = setup();
  for (const n of [1, 2, 3]) batcher.add({ kind: "x", n });
  assert.equal(timers.length, 1, "one timer for the burst");
  assert.equal(sent.length, 0);
  await fire();
  assert.deepEqual(
    lines(sent[0]).map((e) => e.n),
    [1, 2, 3],
  );
});

test("a long backlog goes in several batches, one per interval", async () => {
  const { batcher, sent, fire } = setup({ maxBatchBytes: 40 });
  for (let n = 0; n < 6; n++) batcher.add({ kind: "x", n });
  await fire();
  await fire();
  assert.equal(sent.length, 2);
  assert.ok(sent.every((text) => text.length <= 45));
});

test("what the queue dropped is said in the next batch", async () => {
  const queue = new BoundedQueue({ maxLines: 2 });
  const { batcher, sent, fire } = setup({ queue });
  for (let n = 0; n < 5; n++) batcher.add({ kind: "x", n });
  await fire();
  assert.deepEqual(
    lines(sent[0]).map((e) => e.kind),
    ["dropped", "x", "x"],
  );
  assert.equal(lines(sent[0])[0].count, 3);
});

test("flushNow sends everything left by the route for a page that is going", () => {
  const { batcher, sent, last } = setup({ maxBatchBytes: 40 });
  for (let n = 0; n < 4; n++) batcher.add({ kind: "x", n });
  batcher.flushNow();
  assert.equal(sent.length, 0);
  assert.equal(last.flatMap(lines).length, 4);
});

test("a refusal by the server stops it for good", async () => {
  const { batcher, sent, timers, fire } = setup({
    result: { ok: false, status: 404, refused: true },
  });
  const stops = [];
  batcher.onStop = (status) => stops.push(status);
  batcher.add({ kind: "x" });
  await fire();
  batcher.add({ kind: "y" });
  assert.deepEqual(stops, [404]);
  assert.equal(timers.length, 0);
  assert.equal(sent.length, 1);
});

test("a failed send loses that batch and goes on", async () => {
  const { batcher, sent, fire } = setup({ result: { ok: false, status: 0, refused: false } });
  batcher.add({ kind: "x" });
  await fire();
  batcher.add({ kind: "y" });
  await fire();
  assert.equal(sent.length, 2);
});

test("serialise cuts a long string and survives a cycle", () => {
  assert.ok(serialise({ text: "x".repeat(5000) }).length < 2200);
  const cycle = {};
  cycle.self = cycle;
  assert.equal(JSON.parse(serialise({ kind: "k", ...cycle })).kind, "unserialisable");
});
