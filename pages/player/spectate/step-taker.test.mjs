import assert from "node:assert/strict";
import { test } from "node:test";
import { stepTaker } from "./step-taker.mjs";

const settle = () => new Promise((resolve) => setImmediate(resolve));

// A page whose question about the release waits for `answer(reloads)`.
function page() {
  const did = { performed: [], shown: [], session: { user: "amy" } };
  let answer;
  const take = stepTaker({
    reloadsFor: () => new Promise((resolve) => (answer = resolve)),
    session: () => did.session,
    perform: (step) => did.performed.push(step),
    onPending: (pending) => did.shown.push(pending),
  });
  const answered = async (reloads) => {
    answer(reloads);
    await settle();
  };
  return { did, take, answered };
}

test("a press shows at once, and a second one while it is pending does nothing", async () => {
  const { did, take, answered } = page();
  take("create");
  assert.deepEqual(did.shown, [true]);
  take("create");
  await answered(false);
  assert.deepEqual(did.performed, ["create"]);
  assert.deepEqual(did.shown, [true, false]);
  take("join");
  await answered(false);
  assert.deepEqual(did.performed, ["create", "join"]);
});

test("a logout during the wait drops the step, also when someone logs in again", async () => {
  for (const later of [null, { user: "bo" }]) {
    const { did, take, answered } = page();
    take("rejoin");
    did.session = later;
    await answered(false);
    assert.deepEqual(did.performed, []);
    assert.deepEqual(did.shown, [true, false]);
  }
});

test("while the page reloads nothing else is taken", async () => {
  const { did, take, answered } = page();
  take("create");
  await answered(true);
  take("join");
  assert.deepEqual(did.performed, []);
  assert.deepEqual(did.shown, [true]);
});
