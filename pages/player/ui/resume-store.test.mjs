import assert from "node:assert/strict";
import { test } from "node:test";
import { ResumeStore } from "./resume-store.mjs";

const DAY = 24 * 3600 * 1000;

// A store over an in-memory storage, with a clock the test moves.
function storeAt(options = {}) {
  const items = new Map();
  const storage = {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
  };
  const clock = { now: 0 };
  const store = new ResumeStore({ storage, now: () => clock.now, ...options });
  return { store, clock };
}

const camera = { x: 100, z: 200, distance: 900 };

test("a replay's place is given back as it was kept", () => {
  const { store } = storeAt();
  store.save("rec:a", { frame: 3000, camera, view: { fog: 1 } });
  assert.deepEqual(store.load("rec:a"), { frame: 3000, camera, view: { fog: 1 }, at: 0 });
  assert.equal(store.load("rec:b"), null);
});

test("a place older than the limit is forgotten", () => {
  const { store, clock } = storeAt({ maxAgeMs: 30 * DAY });
  store.save("rec:a", { frame: 10 });
  clock.now = 31 * DAY;
  assert.equal(store.load("rec:a"), null);
});

test("only the most recently left replays are kept", () => {
  const { store, clock } = storeAt({ limit: 2 });
  for (const [i, key] of ["rec:a", "rec:b", "rec:c"].entries()) {
    clock.now = i;
    store.save(key, { frame: i });
  }
  assert.equal(store.load("rec:a"), null);
  assert.equal(store.load("rec:c").frame, 2);
});

test("a forgotten replay is gone", () => {
  const { store } = storeAt();
  store.save("rec:a", { frame: 10 });
  store.forget("rec:a");
  assert.equal(store.load("rec:a"), null);
});

test("without storage nothing is kept and nothing fails", () => {
  const store = new ResumeStore({ storage: null });
  store.save("rec:a", { frame: 10 });
  assert.equal(store.load("rec:a"), null);
});

test("a damaged entry is not given back", () => {
  const storage = { getItem: () => "not json", setItem() {} };
  assert.equal(new ResumeStore({ storage }).load("rec:a"), null);
});
