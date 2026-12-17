import assert from "node:assert/strict";
import { test } from "node:test";
import { SoundBank } from "./sound-bank.mjs";
import { buffer } from "./tests/testing.mjs";

const tick = () => new Promise((r) => setTimeout(r, 0));

// A bank over files of one byte each; `missing` files are not there.
function bankOf({ ready = () => true, concurrency, budgetBytes, missing = [] } = {}) {
  const reads = [];
  const bank = new SoundBank({
    read: async (file) => {
      reads.push(file);
      return missing.includes(file) ? null : new Uint8Array(1);
    },
    decode: async () => buffer(1),
    ready,
    concurrency,
    budgetBytes,
  });
  return { bank, reads };
}

test("a sound is fetched on first use and given once decoded", async () => {
  const { bank, reads } = bankOf();
  assert.equal(bank.get("a.wav"), null);
  await tick();
  assert.ok(bank.get("a.wav"));
  assert.deepEqual(reads, ["a.wav"]);
});

test("nothing is fetched while the stream is not ready", async () => {
  let ready = false;
  const { bank, reads } = bankOf({ ready: () => ready });
  bank.request("a.wav");
  await tick();
  assert.deepEqual(reads, []);
  ready = true;
  bank.pump();
  await tick();
  assert.deepEqual(reads, ["a.wav"]);
});

test("at most `concurrency` fetches at once, the rest in order", async () => {
  const { bank, reads } = bankOf({ concurrency: 1 });
  bank.request("a.wav");
  bank.request("b.wav");
  assert.deepEqual(reads, ["a.wav"]);
  await tick();
  await tick();
  assert.deepEqual(reads, ["a.wav", "b.wav"]);
});

test("a missing sound is not asked for again", async () => {
  const { bank, reads } = bankOf({ missing: ["a.wav"] });
  bank.get("a.wav");
  await tick();
  bank.get("a.wav");
  await tick();
  assert.deepEqual(reads, ["a.wav"]);
  assert.equal(bank.stats.failed, 1);
});

test("past the byte budget the least recently used sound goes", async () => {
  const { bank } = bankOf({ budgetBytes: 2 * 44100 * 4 });
  for (const f of ["a.wav", "b.wav"]) bank.request(f);
  await tick();
  bank.get("a.wav"); // a is now the most recent
  bank.request("c.wav");
  await tick();
  assert.deepEqual([...bank.buffers.keys()], ["a.wav", "c.wav"]);
});
