import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError, isMissing, isRetryable, PROBLEMS, reasonOf } from "./problems.mjs";

test("every problem has a title and a short text that ends a sentence", () => {
  for (const [name, make] of Object.entries(PROBLEMS)) {
    const { title, text } = make("the replay list", "a reason");
    assert.ok(title.length > 0 && title.length <= 60, `${name}: ${title}`);
    assert.ok(text.length > 0 && text.length <= 200, `${name}: ${text}`);
    assert.match(text, /\.$/, name);
  }
});

test("a missing file is not asked again; a server error or a lost connection is", () => {
  assert.ok(isMissing(new HttpError("/x", 404)));
  assert.ok(!isRetryable(new HttpError("/x", 404)));
  assert.ok(isRetryable(new HttpError("/x", 503)));
  assert.ok(isRetryable(new TypeError("Failed to fetch")));
  assert.ok(!isRetryable(Object.assign(new Error("not an index"), { wrongFormat: true })));
});

test("the reason names the server's answer, or that there was none", () => {
  assert.match(reasonOf(new HttpError("/x", 503)), /HTTP 503/);
  assert.match(reasonOf(new TypeError("Failed to fetch")), /could not be reached/);
});

test("a failure the page names says what happened and what to do", () => {
  const { title, text } = PROBLEMS.listFailed(new HttpError("/x", 502));
  assert.equal(title, "The replay list did not load");
  assert.match(text, /\(HTTP 502\)\. Check your connection, then try again\./);
});
