import assert from "node:assert/strict";
import { test } from "node:test";
import { afterLastBlast } from "./last-blast.mjs";

// The page and how often the end screen was shown on it.
function watched(context) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const target = new EventTarget();
  const seen = { shown: 0 };
  afterLastBlast(() => seen.shown++, { target });
  const send = (type, fields = {}) =>
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
  return { seen, send, wait: (ms) => context.mock.timers.tick(ms) };
}

test("the end screen comes three seconds after the end", (context) => {
  const { seen, wait } = watched(context);
  wait(2999);
  assert.equal(seen.shown, 0);
  wait(1);
  assert.equal(seen.shown, 1);
});

for (const type of ["keydown", "pointerdown"])
  test(`a ${type} shows it at once, and only once`, (context) => {
    const { seen, send, wait } = watched(context);
    send(type);
    assert.equal(seen.shown, 1);
    send(type);
    wait(5000);
    assert.equal(seen.shown, 1);
  });

test("a key held since before the end does not", (context) => {
  const { seen, send } = watched(context);
  send("keydown", { repeat: true });
  assert.equal(seen.shown, 0);
});

test("a key held on does not click on it either", (context) => {
  const { send } = watched(context);
  send("keydown");
  send("keydown", { repeat: true });
  assert.equal(send("click"), false);
});

test("the press that shows it does not click on it, the next press does", (context) => {
  const { send } = watched(context);
  send("pointerdown");
  assert.equal(send("click"), false); // dropped
  send("pointerdown");
  assert.equal(send("click"), true);
});
