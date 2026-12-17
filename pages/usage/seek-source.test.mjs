import assert from "node:assert/strict";
import { test } from "node:test";
import { listenForSeeks, RECENT_MS, SeekSource } from "./seek-source.mjs";

const at = (inTimeline) => ({ closest: () => (inTimeline ? {} : null) });

test("a seek is told by the input just before it", () => {
  const clock = { now: 0 };
  const source = new SeekSource(() => clock.now);
  assert.equal(source.via(), "auto");
  source.input({ type: "pointerdown", target: at(true) });
  assert.equal(source.via(), "timeline");
  source.input({ type: "pointerdown", target: at(false) });
  assert.equal(source.via(), "control");
  source.input({ type: "keydown", target: at(false) });
  assert.equal(source.via(), "keys");
  clock.now = RECENT_MS + 1;
  assert.equal(source.via(), "auto");
});

test("the document's presses and keys are listened to until stopped", () => {
  const document = new EventTarget();
  const source = new SeekSource(() => 0);
  const stop = listenForSeeks(document, source);
  document.dispatchEvent(new Event("keydown"));
  assert.equal(source.via(), "keys");
  stop();
  source.last = null;
  document.dispatchEvent(new Event("keydown"));
  assert.equal(source.via(), "auto");
});
