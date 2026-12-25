import assert from "node:assert/strict";
import { test } from "node:test";
import { listenTo } from "../../usage/track.mjs";
import { createQuietWatch, LOST_TEXT, QUIET_TEXT } from "./load-quiet.mjs";
import { createLoading } from "./loading.mjs";

const SECOND = 1000;

// A loading screen run a second at a time; `pass(s, message)` sends `message()` each second.
function loading(t) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let now = 0;
  let shown;
  const events = [];
  listenTo((name, fields) => events.push([name, fields]));
  const load = createLoading({
    show: (_text, snapshot) => {
      shown = snapshot;
    },
    log: () => {},
    clock: () => now,
    quietMs: 60 * SECOND,
  });
  t.after(() => {
    load.stop();
    listenTo(null);
  });
  return {
    load,
    events,
    quiet: () => shown.quiet,
    error: () => shown.error,
    pass(seconds, message = () => null) {
      for (let s = 1; s <= seconds; s++) {
        now += SECOND;
        const data = message(s);
        if (data) load.receive(data);
        t.mock.timers.tick(SECOND);
      }
    },
    sleep(seconds) {
      now += seconds * SECOND;
      t.mock.timers.tick(SECOND);
    },
  };
}

const download = (receivedBytes) => ({
  progress: { phase: "download", batch: 1, plannedFiles: 1, plannedBytes: 1e8, receivedBytes },
});

test("a start that stops at the engine program says so after a minute, and reports it once", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "load-engine" });
  page.pass(59);
  assert.equal(page.quiet(), null);
  page.pass(120);
  assert.equal(page.quiet(), QUIET_TEXT);
  assert.equal(page.error(), null);
  assert.deepEqual(page.events, [["load_stalled", { step: "load-engine", seconds: 60 }]]);
});

test("a download that moves, however slowly, is never called quiet", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "download" });
  page.pass(600, (s) => (s % 50 === 0 ? download(s) : null));
  assert.equal(page.quiet(), null);
  assert.deepEqual(page.events, []);
});

test("retries and repeated numbers are not news", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "download" });
  page.load.receive(download(1000));
  page.pass(61, (s) => (s % 2 ? download(1000) : { note: "retry 1 of a file" }));
  assert.equal(page.quiet(), QUIET_TEXT);
});

test("a lost connection is told at once, and until the first byte", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "download" });
  page.load.receive({ line: "lost" });
  assert.equal(page.quiet(), LOST_TEXT);
  page.pass(120);
  assert.equal(page.quiet(), LOST_TEXT);
  assert.equal(page.error(), null);
  page.load.receive({ line: "back" });
  page.load.receive(download(1000));
  assert.equal(page.quiet(), null);
});

test("the words go once something moves again", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "engine" });
  page.pass(61);
  page.load.receive({ log: ["loading the map"] });
  assert.equal(page.quiet(), null);
});

test("a game that waits for a friend who gets further is not quiet", (t) => {
  const page = loading(t);
  page.load.receive({ phase: "engine" });
  for (let i = 0; i < 5; i++) {
    page.pass(50);
    page.load.moved();
  }
  assert.equal(page.quiet(), null);
});

test("time the page did not run does not count", () => {
  const watch = createQuietWatch(0, 60 * SECOND);
  assert.equal(watch.quiet(SECOND), false);
  assert.equal(watch.quiet(600 * SECOND), false);
  assert.equal(watch.quiet(601 * SECOND), false);
});
