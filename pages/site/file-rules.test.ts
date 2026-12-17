import assert from "node:assert/strict";
import { test } from "node:test";
import { FILE_RULES, fileProblem, siteFileProblems, tableProblems } from "./file-rules.ts";

test("a file without a rule is refused", () => {
  assert.match(fileProblem("code/player/x/data-ABCDEFGH.bin") ?? "", /no rule for \.bin/);
  assert.match(fileProblem("LICENSE") ?? "", /no rule for a file without extension/);
});

test("the host's own files need no rule", () => {
  assert.equal(fileProblem("_headers"), null);
  assert.equal(fileProblem("_redirects"), null);
});

test("a file's name must match its cache class", () => {
  assert.equal(fileProblem("code/a-ABCDEFGH.mjs"), null);
  assert.match(fileProblem("code/a.mjs") ?? "", /its name has no hash/);
  assert.equal(fileProblem("replays/watch.html"), null);
  assert.match(fileProblem("replays/watch-ABCDEFGH.html") ?? "", /its name has a hash/);
});

test("the engine's script is hashed by its folder, its manifest is asked again", () => {
  const engine = "engine/2026.09.03-i17-0123456789ab";
  assert.equal(fileProblem(`${engine}/spring-headless.js`), null);
  assert.equal(fileProblem(`${engine}/manifest.json`), null);
});

test("every compressible rule names a type the host compresses", () => {
  assert.deepEqual(tableProblems(), []);
});

test("a compressible rule with a type the host leaves as it is fails the table", () => {
  const lua = { type: "text/x-lua", compressible: true, cache: "hashed" } as const;
  assert.deepEqual(tableProblems({ ".lua": lua }), [".lua: the host does not compress text/x-lua"]);
});

test("Lua files are served as plain text", () => {
  assert.equal(FILE_RULES[".lua"]?.type, "text/plain; charset=utf-8");
});

test("a site's problems list every file that breaks a rule", () => {
  assert.deepEqual(siteFileProblems(["a-ABCDEFGH.mjs", "b.wasm", "_headers"]), [
    "no rule for .wasm: /b.wasm",
  ]);
});
