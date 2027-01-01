import assert from "node:assert/strict";
import { test } from "node:test";
import { type Recording, settings } from "./record.ts";

const threadsOf = (threads?: number) =>
  settings({ work: "/work", threads } as Recording, "/raw").WorkerThreadCount;

test("the engine decides on its threads unless told", () => {
  assert.equal(threadsOf(), undefined);
  assert.equal(threadsOf(1), "1");
});
