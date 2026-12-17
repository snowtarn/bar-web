import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultWorkerCount, workerSettings, workersFromParams } from "./workers.mjs";

const workers = (query) => workersFromParams(new URLSearchParams(query));

test("the address names a count, or leaves it to the page", () => {
  assert.equal(workers("workers=4"), 4);
  assert.equal(workers("workers=auto"), undefined);
  assert.equal(workers(""), undefined);
});

test("a count that is not a whole number from 1 is refused", () => {
  for (const bad of ["0", "-2", "2.5", "many", ""])
    assert.throws(() => workers(`workers=${bad}`), /not a whole number from 1/);
});

test("the rule never asks for more threads than cores, nor for none", () => {
  assert.equal(defaultWorkerCount(2), 2);
  assert.equal(defaultWorkerCount(1), 1);
  assert.equal(defaultWorkerCount(0), 1);
  assert.equal(defaultWorkerCount(4), 4);
});

test("the rule caps the default at 4, however many cores there are", () => {
  assert.equal(defaultWorkerCount(12), 4);
  assert.equal(defaultWorkerCount(64), 4);
});

test("the address wins over the manifest, the manifest over the rule", () => {
  const manifestSettings = { WorkerThreadCount: "3" };
  assert.deepEqual(workerSettings({ requested: 2, manifestSettings, cores: 12 }), {
    WorkerThreadCount: "2",
  });
  assert.deepEqual(workerSettings({ manifestSettings, cores: 12 }), {});
  assert.deepEqual(workerSettings({ cores: 4 }), { WorkerThreadCount: "4" });
});

test("without an address count, the one remembered on the device", () => {
  const storage = { getItem: () => "6" };
  assert.equal(workersFromParams(new URLSearchParams(""), storage), 6);
  assert.equal(workersFromParams(new URLSearchParams("workers=2"), storage), 2);
  assert.equal(workersFromParams(new URLSearchParams("workers=auto"), storage), undefined);
});
