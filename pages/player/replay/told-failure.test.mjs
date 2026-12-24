import assert from "node:assert/strict";
import { test } from "node:test";
import { downloadProblem, toldFailure } from "./told-failure.mjs";

test("every reason of a download has plain words: no file, no code, a way on", () => {
  for (const reason of ["missing", "server", "content", "network"]) {
    const { title, text } = downloadProblem({ error: "LoadError: pool/96/5f.gz: x", reason });
    assert.doesNotMatch(title + text, /pool|LoadError|[;()]/);
    assert.match(text, /[Tt]ry again/);
  }
});

test("too little storage is told with the size it takes", () => {
  const { text } = downloadProblem({ error: "StorageShort: 419430400 bytes needed" });
  assert.match(text, /about 400 MB more/);
});

test("any other failure points to the log", () => {
  assert.equal(downloadProblem({ error: "TypeError: x" }), null);
  assert.match(toldFailure({ error: "TypeError: x" }).text, /The log below says more/);
});
