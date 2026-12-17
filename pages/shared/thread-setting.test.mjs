import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "./fake-storage.mjs";
import {
  countOf,
  rememberedWorkers,
  rememberWorkerChoice,
  workerChoice,
  workerChoices,
} from "./thread-setting.mjs";

test("a text names auto, a count from 1, or nothing valid", () => {
  assert.equal(countOf("auto"), undefined);
  assert.equal(countOf("6"), 6);
  for (const bad of ["0", "-1", "2.5", "many", "", null]) assert.equal(countOf(bad), null);
});

test("a remembered count is read back; auto forgets it", () => {
  const storage = memoryStorage();
  assert.equal(workerChoice(storage), "auto");
  rememberWorkerChoice("6", storage);
  assert.equal(rememberedWorkers(storage), 6);
  assert.equal(workerChoice(storage), "6");
  rememberWorkerChoice("auto", storage);
  assert.equal(rememberedWorkers(storage), undefined);
});

test("a remembered text that is no count counts as auto", () => {
  const storage = memoryStorage();
  storage.setItem("bar-web.workers", "lots");
  assert.equal(workerChoice(storage), "auto");
});

test("the choices stop at the machine's cores", () => {
  assert.deepEqual(workerChoices(4), ["auto", "1", "2", "3", "4"]);
  assert.deepEqual(workerChoices(12), ["auto", "1", "2", "3", "4", "6", "8", "12"]);
  assert.deepEqual(workerChoices(0), ["auto", "1"]);
});
