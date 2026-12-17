import assert from "node:assert/strict";
import { test } from "node:test";
import { isConnectionRefused, resultError } from "./run-page.ts";

test("a result with an error field is a failure", () => {
  assert.equal(resultError({ error: "no adapter" }), "page reported error: no adapter");
  assert.equal(resultError({ fps: 60 }), undefined);
  assert.equal(resultError(undefined), undefined);
});

test("recognises a refused navigation", () => {
  assert.equal(isConnectionRefused(new Error("page.goto: net::ERR_CONNECTION_REFUSED at x")), true);
  assert.equal(isConnectionRefused(new Error("page.goto: Timeout 5000ms exceeded")), false);
});
