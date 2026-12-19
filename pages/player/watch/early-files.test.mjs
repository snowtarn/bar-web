import assert from "node:assert/strict";
import { test } from "node:test";
import { leaveEarly, takeEarly } from "./early-files.mjs";

const bytes = Uint8Array.of(1, 2);

test("a file the early fetch left is taken once", async () => {
  const env = {};
  leaveEarly("https://x/m.br", Promise.resolve(bytes), env);
  assert.deepEqual(await takeEarly("https://x/m.br", env), bytes);
  assert.equal(await takeEarly("https://x/m.br", env), null);
});

test("a file the early fetch did not get is none", async () => {
  const env = {};
  leaveEarly("https://x/m.br", Promise.reject(new Error("offline")), env);
  assert.equal(await takeEarly("https://x/m.br", env), null);
  assert.equal(await takeEarly("https://x/other.br", env), null);
});
