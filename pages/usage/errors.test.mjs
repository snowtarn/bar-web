import assert from "node:assert/strict";
import { test } from "node:test";
import { benignRejection, watchErrors } from "./errors.mjs";

const collect = () => {
  const entries = [];
  return { entries, log: (e) => entries.push(e) };
};

test("an uncaught error and an unhandled rejection are logged with their stacks", () => {
  const { entries, log } = collect();
  const target = new EventTarget();
  watchErrors(target, log);
  const error = new Error("boom");
  target.dispatchEvent(Object.assign(new Event("error"), { message: "boom", error, lineno: 3 }));
  target.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: new Error("nope") }),
  );
  assert.deepEqual(
    entries.map((e) => [e.kind, e.message]),
    [
      ["error", "boom"],
      ["rejection", "nope"],
    ],
  );
  assert.equal(entries[0].stack, error.stack);
});

test("what was thrown goes with the entry; an error event without one gets its place", () => {
  const thrown = [];
  const target = new EventTarget();
  watchErrors(target, (_entry, t) => thrown.push(t));
  const error = new Error("boom");
  target.dispatchEvent(Object.assign(new Event("error"), { message: "boom", error }));
  target.dispatchEvent(
    Object.assign(new Event("error"), {
      message: "Script error.",
      filename: "/a.js",
      lineno: 3,
      colno: 4,
    }),
  );
  target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: "plain" }));
  assert.equal(thrown[0], error);
  assert.deepEqual(thrown[1], { message: "Script error.", stack: "    at /a.js:3:4" });
  assert.equal(thrown[2], "plain");
});

test("a view transition the browser cut short is not logged; other rejections are", () => {
  const { entries, log } = collect();
  const target = new EventTarget();
  watchErrors(target, log);
  const aborted = new DOMException(
    "Transition was aborted because of invalid state. ViewTransition opt-in disabled",
    "InvalidStateError",
  );
  target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: aborted }));
  target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: new Error("x") }));
  assert.deepEqual(
    entries.map((e) => e.message),
    ["x"],
  );
  assert.equal(benignRejection(new Error("Transition was skipped")), true);
  assert.equal(benignRejection(undefined), false);
});
