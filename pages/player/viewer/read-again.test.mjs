import assert from "node:assert/strict";
import { test } from "node:test";
import { readLostAgain } from "./read-again.mjs";

// A page with a viewer that counts how often it is told to ask again; tick(): the time is up.
function pageWithViewer() {
  const page = { asked: 0, document: { visibilityState: "visible" } };
  const browser = Object.assign(new EventTarget(), {
    document: page.document,
    setInterval: (tick) => {
      page.tick = tick;
    },
  });
  readLostAgain([{ retryLost: () => page.asked++ }], browser);
  return { page, browser };
}

test("lost files are asked for again when the browser is online again", () => {
  const { page, browser } = pageWithViewer();
  assert.equal(page.asked, 0);
  browser.dispatchEvent(new Event("online"));
  assert.equal(page.asked, 1);
});

test("lost files are asked for again now and then, but not by a hidden page", () => {
  const { page } = pageWithViewer();
  page.tick();
  assert.equal(page.asked, 1);
  page.document.visibilityState = "hidden";
  page.tick();
  assert.equal(page.asked, 1);
});
