import assert from "node:assert/strict";
import { test } from "node:test";
import { readGameJson } from "./game-json.mjs";

const files = { "a.json": '{"ui":{"x":"y"}}', "bad.json": "{" };
const read = async (path) => {
  if (!(path in files)) throw new Error("no such file");
  return new TextEncoder().encode(files[path]);
};

test("a game file's JSON is read; a missing or broken one, or no reader, gives null", async () => {
  assert.deepEqual(await readGameJson(read, "a.json"), { ui: { x: "y" } });
  assert.equal(await readGameJson(read, "missing.json"), null);
  assert.equal(await readGameJson(read, "bad.json"), null);
  assert.equal(await readGameJson(null, "a.json"), null);
});
