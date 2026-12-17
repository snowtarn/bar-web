import assert from "node:assert/strict";
import { test } from "node:test";
import { sleepSwitch } from "./sleep-switch.mjs";

const memory = () => new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });

test("set writes the skip word and counts reads the counters", () => {
  const mem = memory();
  const words = new Int32Array(mem.buffer, 64, 3);
  const control = sleepSwitch(mem, 64);
  control.set(true);
  assert.equal(words[0], 1);
  control.set(false);
  assert.equal(words[0], 0);
  words[1] = 5;
  words[2] = 7;
  assert.deepEqual(control.counts(), { skipped: 5, slept: 7 });
});

test("without the switch (address 0) nothing happens", () => {
  const control = sleepSwitch(memory(), 0);
  control.set(true);
  assert.equal(control.counts(), null);
});
