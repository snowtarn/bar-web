import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestProblem } from "./web-manifest.ts";

const URL = "http://127.0.0.1:1/watch/manifest.webmanifest";

test("a page without a manifest has no manifest problem", () => {
  assert.equal(manifestProblem(false, { url: "", errors: [] }), null);
});

test("a linked manifest that loaded is fine", () => {
  assert.equal(manifestProblem(true, { url: URL, errors: [], data: "{}" }), null);
});

test("a linked manifest that did not load is a problem", () => {
  assert.equal(manifestProblem(true, { url: URL, errors: [] }), `web manifest ${URL} did not load`);
});

test("a manifest's errors are named", () => {
  const errors = [{ message: "syntax error" }];
  assert.equal(manifestProblem(true, { url: URL, errors }), `web manifest ${URL}: syntax error`);
});
