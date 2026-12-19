import assert from "node:assert/strict";
import { test } from "node:test";
import { leaveEarly, takeEarly } from "./early-files.mjs";

const URL_ = "https://x/m.br";
const bytes = Uint8Array.of(1, 2);

test("a file the early fetch left is taken once", async () => {
  const env = {};
  leaveEarly("minimap", Promise.resolve({ url: URL_, bytes }), env);
  assert.deepEqual(await takeEarly("minimap", URL_, env), bytes);
  assert.equal(await takeEarly("minimap", URL_, env), null);
});

test("a file the early fetch did not get, or got for another address, is none", async () => {
  const env = {};
  leaveEarly("minimap", Promise.reject(new Error("offline")), env);
  assert.equal(await takeEarly("minimap", URL_, env), null);
  leaveEarly("minimap", Promise.resolve({ url: "https://x/other.br", bytes }), env);
  assert.equal(await takeEarly("minimap", URL_, env), null);
  assert.equal(await takeEarly("minimap", URL_, env), null, "nothing left");
});
