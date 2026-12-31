import assert from "node:assert/strict";
import { test } from "node:test";
import { WASM32, WASM64 } from "../../ui/engine-support.mjs";
import { checkWideMemory, staysBelow } from "./wide-memory.mjs";

const answering = (answer) => async () => answer;
const failing = (error) => async () => {
  throw error;
};

test("a browser that reads right above 4 GiB may use memory there", async () => {
  const splat = await checkWideMemory(WASM64, answering({ ok: true, value: 0.75 }));
  assert.equal(staysBelow(splat), false);
});

test("a browser that reads wrongly there is refused", () =>
  assert.rejects(checkWideMemory(WASM64, answering({ ok: false, value: 0 })), /V8 Liftoff bug/));

test("a computer without 4 GiB to spare for the check runs an engine that stays below", async () => {
  const noRoom = new RangeError("WebAssembly.instantiate(): Out of memory");
  assert.equal(staysBelow(await checkWideMemory(WASM64, failing(noRoom))), true);
});

test("any other failure of the check is told", () =>
  assert.rejects(checkWideMemory(WASM64, failing(new Error("refused"))), /refused/));

test("a 32-bit engine is not checked", async () => {
  const splat = await checkWideMemory(WASM32, failing(new Error("asked")));
  assert.equal(staysBelow(splat), false);
});
