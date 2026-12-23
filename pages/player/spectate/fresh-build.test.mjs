import assert from "node:assert/strict";
import { test } from "node:test";
import { refuseStorage } from "../../shared/fake-storage.mjs";
import { freshBuild, startRefusal } from "./fresh-build.mjs";

const HERE = "https://bar.example/lobby";
const STEP = { action: "create", public: true };

function tab() {
  const items = new Map();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  };
}

const serving = (release) => async () => Response.json({ release });
const offline = async () => {
  throw new TypeError("Failed to fetch");
};

function page({ own = "AAAAAAAA", fetchFn, storage = tab(), playing, now = () => 0 }) {
  let reloads = 0;
  const reload = () => reloads++;
  const build = freshBuild({ own, here: HERE, fetchFn, storage, playing, reload, now });
  return { build, storage, reloads: () => reloads };
}

test("another release reloads the page, which then takes the step once", async () => {
  const old = page({ fetchFn: serving("BBBBBBBB") });
  assert.equal(await old.build.reloadsFor(STEP), true);
  assert.equal(old.reloads(), 1);
  const { build } = page({ own: "BBBBBBBB", storage: old.storage });
  assert.deepEqual(build.interrupted(), STEP);
  assert.equal(build.interrupted(), null);
});

test("the same release, an unreachable site.json or a page outside a built site goes on", async () => {
  for (const options of [
    { fetchFn: serving("AAAAAAAA") },
    { fetchFn: offline },
    { fetchFn: serving("BBBBBBBB"), own: null },
  ]) {
    const { build, reloads } = page(options);
    assert.equal(await build.reloadsFor(STEP), false);
    assert.equal(reloads(), 0);
  }
});

test("a reload that brought the old page back is not repeated", async () => {
  const fetchFn = serving("BBBBBBBB");
  const first = page({ fetchFn });
  await first.build.reloadsFor(STEP);
  const again = page({ fetchFn, storage: first.storage });
  assert.equal(await again.build.reloadsFor(STEP), false);
  assert.equal(again.reloads(), 0);
});

test("a release that comes back after a rollback reloads again", async () => {
  const { storage, build } = page({ fetchFn: serving("BBBBBBBB") });
  await build.reloadsFor(STEP);
  page({ own: "BBBBBBBB", storage }); // the reload worked
  const rolledBack = page({ fetchFn: serving("BBBBBBBB"), storage });
  assert.equal(await rolledBack.build.reloadsFor(STEP), true);
});

test("never during a game, nor where the tab keeps nothing", async () => {
  const fetchFn = serving("BBBBBBBB");
  const playing = page({ fetchFn, playing: () => true });
  assert.equal(await playing.build.reloadsFor(STEP), false);
  const refuse = () => {
    throw new Error("refused");
  };
  const storage = { getItem: refuse, setItem: refuse, removeItem: refuse };
  const { build, reloads } = page({ fetchFn, storage });
  assert.equal(await build.reloadsFor(STEP), false);
  assert.equal(build.interrupted(), null);
  assert.equal(reloads(), 0);
});

test("a step from long ago is dropped", async () => {
  const { storage, build } = page({ fetchFn: serving("BBBBBBBB") });
  await build.reloadsFor(STEP);
  const later = page({ own: "BBBBBBBB", storage, now: () => 61_000 });
  assert.equal(later.build.interrupted(), null);
});

test("a room starts only on the release that is out, or when that is not known", async () => {
  const refusal = (fetchFn) => startRefusal({ own: "AAAAAAAA", here: HERE, fetchFn });
  assert.match(await refusal(serving("BBBBBBBB")), /updated/);
  assert.equal(await refusal(serving("AAAAAAAA")), null);
  assert.equal(await refusal(offline), null);
});

test("with blocked site data a page never reloads, since it could not tell the next one", async (t) => {
  refuseStorage(t);
  const reload = () => assert.fail("reloaded");
  const fetchFn = serving("BBBBBBBB");
  const build = freshBuild({ own: "AAAAAAAA", here: HERE, fetchFn, reload });
  assert.equal(await build.reloadsFor(STEP), false);
});
