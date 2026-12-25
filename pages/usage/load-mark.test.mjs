import assert from "node:assert/strict";
import { test } from "node:test";
import { createLockManager } from "../shared/content-store/file-locks.mjs";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { checkedEvent } from "./catalogue.mjs";
import { fakeEnv } from "./fake-page.mjs";
import { claimLost, forgetMarks, LoadMark, MARK_PREFIX } from "./load-mark.mjs";
import { Reporter } from "./reporter.mjs";
import { listenTo, noteStep, track } from "./track.mjs";

const DAY_MS = 24 * 60 * 60 * 1000;
const settled = () => new Promise((resolve) => setImmediate(resolve));

// A browser's tabs share its storage and its locks. A dead tab's locks are free again.
function browser() {
  const storage = memoryStorage();
  let locks = createLockManager();
  const tab = () => {
    const page = fakeEnv({ navigator: { locks } });
    page.env.storage = () => storage;
    return page;
  };
  const killTabs = () => {
    locks = createLockManager();
  };
  return { storage, tab, killTabs };
}

// A load of 7 s in a tab of its own, in the step engine-game.
async function loading(tab) {
  const page = tab();
  const mark = new LoadMark(page.env, () => "engine-game");
  mark.begin("wasm64");
  await settled();
  page.clock.now = 7000;
  page.tick();
  return { ...page, mark };
}

async function lostIn({ env }) {
  const lost = [];
  await claimLost(env, (fields) => lost.push(fields));
  return lost;
}

const LOST = { state: "loading", step: "engine-game", seconds: 7, hidden: false, arch: "wasm64" };

test("a load whose tab was killed is told by the next page load, once", async () => {
  const { tab, killTabs, storage } = browser();
  await loading(tab);
  killTabs();
  assert.deepEqual(await lostIn(tab()), [LOST]);
  assert.ok(checkedEvent("load_lost", LOST));
  assert.equal(storage.items.size, 0);
  assert.deepEqual(await lostIn(tab()), []);
});

test("another tab's running load is not told, and keeps its mark", async () => {
  const { tab, storage } = browser();
  await loading(tab);
  assert.deepEqual(await lostIn(tab()), []);
  assert.equal(storage.items.size, 1);
});

test("a load that ended leaves nothing", async () => {
  const { tab, storage } = browser();
  const { mark, tick } = await loading(tab);
  mark.end();
  tick();
  assert.equal(storage.items.size, 0);
});

test("a load that ends before it has its lock leaves nothing", async () => {
  const { tab, storage } = browser();
  const mark = new LoadMark(tab().env, () => null);
  mark.begin("wasm32");
  mark.end();
  await settled();
  assert.equal(storage.items.size, 0);
});

test("a running game that died says so, without a step", async () => {
  const { tab, killTabs } = browser();
  const { mark } = await loading(tab);
  mark.shown();
  killTabs();
  assert.deepEqual(await lostIn(tab()), [
    { state: "shown", seconds: 7, hidden: false, arch: "wasm64" },
  ]);
});

test("marks forgotten by another tab's switch are not written again", async () => {
  const { tab, storage } = browser();
  const { tick } = await loading(tab);
  forgetMarks(() => storage);
  tick();
  assert.equal(storage.items.size, 0);
});

test("a mark older than a week is dropped untold", async () => {
  const { tab, storage } = browser();
  const page = tab();
  storage.setItem(`${MARK_PREFIX}${page.env.epoch() - 8 * DAY_MS}`, JSON.stringify(LOST));
  assert.deepEqual(await lostIn(page), []);
  assert.equal(storage.items.size, 0);
});

test("without Web Locks nothing is stored", async () => {
  const { env } = fakeEnv();
  new LoadMark(env, () => null).begin("wasm64");
  await settled();
  assert.equal(env.storage().items.size, 0);
});

// A reporter whose page started a skirmish's load.
async function reporting(tab) {
  const page = tab();
  const reporter = new Reporter(page.env, "engine", "0123456789abcdef");
  reporter.send("https://site.example/v1/logs");
  track("skirmish_start", { mode: "local", ai: "barb", arch: "wasm64" });
  await settled();
  return { ...page, reporter };
}

const markIn = ({ items }) => {
  const key = [...items.keys()].find((k) => k.startsWith(MARK_PREFIX));
  return key ? JSON.parse(items.get(key)) : null;
};

test("the reporter's mark follows the load: its steps, its first picture, its end", async (t) => {
  const { tab, storage } = browser();
  const { reporter } = await reporting(tab);
  t.after(() => reporter.stop());
  noteStep("download");
  assert.equal(markIn(storage).step, "download");
  track("skirmish_loaded", { ms: 20_000 });
  assert.equal(markIn(storage).state, "shown");
  track("skirmish_end", { result: "won", seconds: 60 });
  assert.equal(markIn(storage), null);
});

const ENDS = {
  "a failure": ({ reporter }) => reporter.failed(new Error("no engine")),
  "leaving the page": ({ env }) => env.window.dispatchEvent(new Event("pagehide")),
  "switching statistics off": ({ reporter }) => reporter.stop(),
};
for (const [name, end] of Object.entries(ENDS))
  test(`${name} takes the mark away`, async (t) => {
    const { tab, storage } = browser();
    const page = await reporting(tab);
    t.after(() => page.reporter.stop());
    assert.ok(markIn(storage));
    end(page);
    assert.equal(markIn(storage), null);
  });

test("a hidden tab's mark says so: a phone may kill it there", async (t) => {
  const { tab, storage } = browser();
  const { reporter, hide } = await reporting(tab);
  t.after(() => reporter.stop());
  hide();
  assert.equal(markIn(storage).hidden, true);
});

test("the next page load sends load_lost at once", async (t) => {
  const { tab, killTabs } = browser();
  await loading(tab);
  killTabs();
  const page = tab();
  const reporter = new Reporter(page.env, "landing", "0123456789abcdef");
  t.after(() => reporter.stop());
  reporter.send("https://site.example/v1/logs");
  await settled();
  const events = (await page.sent()).flatMap((batch) => batch.events);
  assert.deepEqual(events.at(-1), { name: "load_lost", ...LOST });
  listenTo(null);
});
