import assert from "node:assert/strict";
import { test } from "node:test";
import { initialLogin, loginStep } from "./login-flow.mjs";

// The state after `events` from the form, and whether the last one was dropped.
function after(...events) {
  let state = initialLogin();
  let drop = false;
  for (const event of events) ({ state, drop } = loginStep(state, event));
  return { state, drop };
}

const start = (user = "Amy", kept = true) => ({ type: "start", user, kept });

test("a kept login that connects is logged in", () => {
  const { state } = after(start(), { type: "done", attempt: 1 });
  assert.equal(state.name, "in");
  assert.equal(state.user, "Amy");
});

test("a background login the user cancelled is dropped when it connects later", () => {
  const { state, drop } = after(start(), { type: "cancel" }, { type: "done", attempt: 1 });
  assert.equal(state.name, "out");
  assert.equal(drop, true);
});

test("a login typed while a kept one waits replaces it: the kept one's late answer is dropped", () => {
  const { state, drop } = after(
    start("Amy", true),
    { type: "wait", attempt: 1, seconds: 10 },
    start("Bo", false),
    { type: "done", attempt: 1 },
  );
  assert.equal(drop, true);
  assert.deepEqual([state.name, state.user, state.kept], ["logging-in", "Bo", false]);
  assert.equal(
    after(start("Amy"), start("Bo", false), { type: "done", attempt: 2 }).state.user,
    "Bo",
  );
});

test("waiting and failing belong to their attempt", () => {
  assert.equal(after(start(), { type: "wait", attempt: 1, seconds: 5 }).state.wait, 5);
  const failed = after(start(), { type: "failed", attempt: 1, reason: "refused" }).state;
  assert.deepEqual(failed, { name: "out", reason: "refused", attempt: 1 });
  assert.equal(after(start(), start(), { type: "failed", attempt: 1 }).state.name, "logging-in");
});

test("the lobby ending shows the form with why; a logout shows it without", () => {
  const ended = after(start(), { type: "done", attempt: 1 }, { type: "ended", reason: "closed" });
  assert.deepEqual([ended.state.name, ended.state.reason], ["out", "closed"]);
  assert.equal(
    after(start(), { type: "done", attempt: 1 }, { type: "logout" }).state.reason,
    undefined,
  );
});
