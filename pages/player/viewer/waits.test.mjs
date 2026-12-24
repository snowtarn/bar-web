import assert from "node:assert/strict";
import { test } from "node:test";
import { untilShown } from "./waits.mjs";

const page = (visibilityState) => Object.assign(new EventTarget(), { visibilityState });

test("a page in view waits for nothing", () => untilShown(page("visible")));

test("a hidden page waits until it is shown", async () => {
  const doc = page("hidden");
  let shown = false;
  const waiting = untilShown(doc).then(() => {
    shown = true;
  });
  doc.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(shown, false);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  await waiting;
  assert.equal(shown, true);
});
