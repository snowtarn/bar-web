import assert from "node:assert/strict";
import { test } from "node:test";
import { createQuietReads } from "./quiet-reads.mjs";

// Time goes on by one wait at each call of `pass`.
function clock() {
  const waiting = [];
  const sleep = () => new Promise((resolve) => waiting.push(resolve));
  const pass = async () => {
    for (const resolve of waiting.splice(0)) resolve();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { sleep, pass };
}

function reads() {
  const { sleep, pass } = clock();
  const { counted, quiet } = createQuietReads({ sleep });
  const seen = { quiet: false };
  const wait = () => quiet().then(() => (seen.quiet = true));
  return { counted, wait, pass, seen };
}

test("without reads it is quiet after one wait", async () => {
  const { wait, pass, seen } = reads();
  wait();
  assert.equal(seen.quiet, false);
  await pass();
  assert.equal(seen.quiet, true);
});

test("a read that runs holds the quiet up until it is over", async () => {
  const { counted, wait, pass, seen } = reads();
  let answer;
  const read = counted(() => new Promise((resolve) => (answer = resolve)))("a file");
  wait();
  await pass();
  await pass();
  assert.equal(seen.quiet, false);
  answer("bytes");
  assert.equal(await read, "bytes");
  await pass();
  assert.equal(seen.quiet, true);
});

test("a read that came and went meanwhile makes it wait once more", async () => {
  const { counted, wait, pass, seen } = reads();
  wait();
  await counted(async () => "bytes")("a file");
  await pass();
  assert.equal(seen.quiet, false);
  await pass();
  assert.equal(seen.quiet, true);
});

test("a read that failed is over too", async () => {
  const { counted, wait, pass, seen } = reads();
  const failing = counted(async () => Promise.reject(new Error("gone")));
  await assert.rejects(failing("a file"), /gone/);
  wait();
  await pass();
  assert.equal(seen.quiet, true);
});
