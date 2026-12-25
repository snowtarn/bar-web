import assert from "node:assert/strict";
import { test } from "node:test";
import { GpuWait } from "./gpu-wait.ts";

const never = new Promise<void>(() => {});

test("it is on until the GPU is done", async () => {
  const wait = new GpuWait();
  const done = wait.until(Promise.resolve(), 50);
  assert.ok(wait.on);
  await done;
  assert.ok(!wait.on);
});

test("it ends at its limit", async () => {
  const wait = new GpuWait();
  await wait.until(never, 1);
  assert.ok(!wait.on);
});

test("it ends when the device is lost", async () => {
  const wait = new GpuWait();
  await wait.until(Promise.reject(new Error("lost")), 50);
  assert.ok(!wait.on);
});
