import assert from "node:assert/strict";
import { test } from "node:test";
import { errorText } from "./error-text.mjs";

test("a V8 stack already starts with the message", () => {
  const error = new Error("boom");
  assert.equal(errorText(error), error.stack);
});

test("a stack of frames only gets the name and message in front", () => {
  const error = Object.assign(new Error("disk full"), { stack: "write@[native code]" });
  error.name = "QuotaExceededError";
  assert.equal(errorText(error), "QuotaExceededError: disk full\nwrite@[native code]");
});

test("something that is not an error is shown as it is", () => {
  assert.equal(errorText("plain"), "plain");
});
