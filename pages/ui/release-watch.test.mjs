import assert from "node:assert/strict";
import { test } from "node:test";
import { deployedRelease, failedLoad, isNewer, watchRelease } from "./release-watch.mjs";

const HERE = "https://bar.example/replays";

// site.json answering with `release` (null: no answer); the addresses asked are in `asked`.
function siteJson(release) {
  const asked = [];
  const fetchFn = async (url, init) => {
    asked.push(`${url} ${init?.cache}`);
    if (release.now === null) return new Response("", { status: 404 });
    return Response.json({ version: 1, release: release.now });
  };
  return { asked, fetchFn };
}

// A window with its listeners by event name and one interval.
function fakeWindow() {
  const listeners = new Map();
  const add = (name, fn) => listeners.set(name, fn);
  const remove = (name) => listeners.delete(name);
  const doc = { visibilityState: "visible", addEventListener: add, removeEventListener: remove };
  return {
    listeners,
    document: doc,
    interval: null,
    addEventListener: add,
    removeEventListener: remove,
    setInterval(fn) {
      this.interval = fn;
      return 1;
    },
    clearInterval() {
      this.interval = null;
    },
  };
}

function watch(release, own = "AAAAAAAA") {
  const { asked, fetchFn } = siteJson(release);
  const win = fakeWindow();
  const told = [];
  const watcher = watchRelease({ own, here: HERE, fetchFn, win, onNewer: (r) => told.push(r) });
  return { asked, win, told, watcher };
}

test("site.json is asked again, never taken from the cache", async () => {
  const { asked, fetchFn } = siteJson({ now: "BBBBBBBB" });
  assert.equal(await deployedRelease(HERE, fetchFn), "BBBBBBBB");
  assert.deepEqual(asked, ["https://bar.example/site.json no-cache"]);
  assert.equal(await deployedRelease(HERE, siteJson({ now: null }).fetchFn), null);
});

test("only another known release is newer", () => {
  assert.equal(isNewer("AAAAAAAA", "BBBBBBBB"), true);
  assert.equal(isNewer("AAAAAAAA", "AAAAAAAA"), false);
  assert.equal(isNewer("AAAAAAAA", null), false);
  assert.equal(isNewer(undefined, "BBBBBBBB"), false);
});

test("the same release tells nothing; a newer one is told once and the watch stops", async () => {
  const release = { now: "AAAAAAAA" };
  const { win, told, watcher } = watch(release);
  assert.equal(await watcher.check(), false);
  release.now = "BBBBBBBB";
  assert.equal(await watcher.check(), true);
  assert.equal(await watcher.check(), false);
  assert.deepEqual(told, ["BBBBBBBB"]);
  assert.equal(win.interval, null);
  assert.equal(win.listeners.size, 0);
});

test("it looks on focus, on coming into view, on a timer and after a failed load", async () => {
  const { asked, win } = watch({ now: "AAAAAAAA" });
  for (const name of ["focus", "visibilitychange", "error", "unhandledrejection"])
    assert.ok(win.listeners.has(name), name);
  assert.equal(typeof win.interval, "function");
  await win.listeners.get("focus")();
  await win.listeners.get("unhandledrejection")({ reason: new Error("x") });
  await win.listeners.get("unhandledrejection")({
    reason: new TypeError("Failed to fetch dynamically imported module: https://bar.example/a.mjs"),
  });
  assert.equal(asked.length, 2);
});

test("the timer asks only while the page is in view", async () => {
  const { asked, win } = watch({ now: "AAAAAAAA" });
  win.document.visibilityState = "hidden";
  await win.interval();
  assert.equal(asked.length, 0);
  win.document.visibilityState = "visible";
  await win.interval();
  assert.equal(asked.length, 1);
});

test("a page outside a built site has no release and watches nothing", async () => {
  const { asked, win, watcher } = watch({ now: "BBBBBBBB" }, null);
  assert.equal(await watcher.check(), false);
  assert.equal(win.listeners.size, 0);
  assert.equal(asked.length, 0);
});

test("a failed load is a script's or a stylesheet's error, or a failed import", () => {
  const window = {};
  assert.equal(failedLoad({ target: { tagName: "SCRIPT" }, currentTarget: window }), true);
  assert.equal(failedLoad({ target: { tagName: "LINK" }, currentTarget: window }), true);
  assert.equal(failedLoad({ target: { tagName: "IMG" }, currentTarget: window }), false);
  assert.equal(failedLoad({ target: window, currentTarget: window, message: "boom" }), false);
  assert.equal(failedLoad({ reason: new TypeError("Importing a module script failed.") }), true);
});
