import assert from "node:assert/strict";
import { test } from "node:test";
import { watchConsole, watchLifecycle } from "./hooks.mjs";

const collect = () => {
  const entries = [];
  return { entries, log: (e) => entries.push(e) };
};

test("console.error, warn and info are logged and still printed; log only when verbose", () => {
  const printed = [];
  const fake = () => ({
    error: (...a) => printed.push(["error", ...a]),
    warn: (...a) => printed.push(["warn", ...a]),
    info: (...a) => printed.push(["info", ...a]),
    log: (...a) => printed.push(["log", ...a]),
    debug: () => {},
  });
  const quiet = collect();
  const c1 = fake();
  watchConsole(c1, quiet.log);
  c1.error("bad", { n: 1 });
  c1.log("chatter");
  assert.deepEqual(quiet.entries, [{ kind: "console", level: "error", text: 'bad {"n":1}' }]);
  assert.equal(printed.length, 2, "both still printed");
  const loud = collect();
  const c2 = fake();
  watchConsole(c2, loud.log, { verbose: true });
  c2.log("chatter");
  assert.equal(loud.entries[0].level, "log");
});

test("stopping puts the console back", () => {
  const original = () => {};
  const c = { error: original, warn: original, info: original };
  const stop = watchConsole(c, () => {});
  assert.notEqual(c.error, original);
  stop();
  assert.equal(c.error, original);
});

test("the page going to the background is logged with its visibility", () => {
  const { entries, log } = collect();
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  watchLifecycle(win, doc, log);
  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(entries, [
    { kind: "lifecycle", what: "visibilitychange", visibility: "hidden" },
  ]);
});
