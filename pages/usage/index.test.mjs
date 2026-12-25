import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import { QUEUE_KEY } from "./delivery.mjs";
import { fakeEnv, fakePlayer } from "./fake-page.mjs";
import { startUsage, usageHandle } from "./index.mjs";
import { MARK_PREFIX } from "./load-mark.mjs";
import { VISITOR_KEY } from "./visitor.mjs";

const TOKEN = "0123456789abcdef0123456789abcdef";
const ON = { usage: { events: "/v1/logs", webAnalytics: TOKEN } };

// The settings' storage, with the usage switch at `value` where given.
const storage = (value = null) => memoryStorage(value === null ? {} : { "bar-web.usage": value });

// The usage handle of a watch page whose site says `site`, after the first picture.
async function open({ site = ON, navigator, kept = null } = {}) {
  const page = fakeEnv({ navigator, site });
  const store = storage(kept);
  const usage = startUsage("watch", { env: page.env, storage: store, site: page.site });
  usage.attachPlayer(fakePlayer());
  await usage.ready;
  usage.firstPicture(800);
  return { ...page, usage, store };
}

test("on where the site names an events address, with Web Analytics", async () => {
  const { usage, sent, scripts } = await open();
  assert.equal(usage.enabled, true);
  assert.equal(usageHandle(), usage);
  assert.deepEqual(
    (await sent())[0].events.map((e) => e.name),
    ["start", "entry", "open", "first_picture"],
  );
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0]["data-cf-beacon"], JSON.stringify({ token: TOKEN, spa: false }));
});

test("a site with only the Web Analytics token gets the beacon and sends no events", async () => {
  const { usage, sent, scripts } = await open({ site: { usage: { webAnalytics: TOKEN } } });
  assert.equal(usage.enabled, true);
  assert.deepEqual(await sent(), []);
  assert.equal(scripts.length, 1);
});

test("off where the site has no statistics", async () => {
  const { usage, sent, scripts } = await open({ site: {} });
  assert.equal(usage.enabled, false);
  assert.equal(usage.available, false);
  assert.deepEqual(await sent(), []);
  assert.deepEqual(scripts, []);
});

test("on when the browser sends Global Privacy Control or Do Not Track", async () => {
  for (const navigator of [{ globalPrivacyControl: true }, { doNotTrack: "1" }]) {
    const { usage } = await open({ navigator });
    assert.equal(usage.enabled, true);
  }
});

test("off when switched off on this device", async () => {
  const { usage, sent } = await open({ kept: "off" });
  assert.equal(usage.enabled, false);
  assert.equal(usage.available, true);
  assert.deepEqual(await sent(), []);
});

test("switched off, what an earlier page load left to send is forgotten", async () => {
  const page = fakeEnv({ site: ON });
  page.env.storage().setItem(QUEUE_KEY, "[]");
  page.env.storage().setItem(`${MARK_PREFIX}1`, "{}");
  const usage = startUsage("watch", { env: page.env, storage: storage("off"), site: page.site });
  await usage.ready;
  assert.equal(page.env.storage().getItem(QUEUE_KEY), null);
  assert.equal(page.env.storage().getItem(`${MARK_PREFIX}1`), null);
});

test("the switch turns it off and on, and is remembered", async () => {
  const { usage, store, sent } = await open();
  await usage.setEnabled(false);
  assert.equal(usage.enabled, false);
  assert.equal(store.items.get("bar-web.usage"), "off");
  await usage.setEnabled(true);
  assert.equal(usage.enabled, true);
  assert.equal(store.items.get("bar-web.usage"), "on");
  const sessions = new Set((await sent()).map((b) => b.session));
  assert.equal(sessions.size, 2); // a new session after being switched off
});

test("an error before the decision is sent once statistics are on", async () => {
  const page = fakeEnv({ site: ON });
  const usage = startUsage("watch", { env: page.env, storage: storage(), site: page.site });
  page.env.window.dispatchEvent(Object.assign(new Event("error"), { message: "early 1" }));
  await usage.ready;
  page.hide();
  const events = (await page.sent()).flatMap((b) => b.events);
  const error = events.find((e) => e.name === "error");
  assert.deepEqual([error.kind, error.message, error.state], ["error", "early 1", "loading"]);
});

test("the engine page counts actions but loads no Web Analytics beacon", async () => {
  const page = fakeEnv({ site: ON });
  const usage = startUsage("engine", { env: page.env, storage: storage(), site: page.site });
  await usage.ready;
  assert.equal(usage.enabled, true);
  assert.deepEqual(page.scripts, []);
});

// The visitor ids of the batches a page sent (one per batch).
const visitorsOf = async (sent) => (await sent()).map((b) => b.context.visitor);

test("batches carry the visitor id the device keeps, the same on the next page load", async () => {
  const first = await open();
  const [visitor] = await visitorsOf(first.sent);
  assert.match(visitor, /^[0-9a-f]{16}$/);
  assert.equal(first.env.storage().getItem(VISITOR_KEY), visitor);
  const next = fakeEnv({ site: ON });
  next.env.storage = first.env.storage;
  const usage = startUsage("watch", { env: next.env, storage: storage(), site: next.site });
  await usage.ready;
  next.hide();
  assert.deepEqual(new Set(await visitorsOf(next.sent)), new Set([visitor]));
});

test("switching statistics off deletes the visitor id, and back on makes a new one", async () => {
  const { usage, env, sent } = await open();
  const [before] = await visitorsOf(sent);
  await usage.setEnabled(false);
  assert.equal(env.storage().getItem(VISITOR_KEY), null);
  await usage.setEnabled(true);
  const after = (await visitorsOf(sent)).at(-1);
  assert.notEqual(after, before);
});

test("switched off, no visitor id is made or kept", async () => {
  const page = fakeEnv({ site: ON });
  page.env.storage().setItem(VISITOR_KEY, "0123456789abcdef");
  const usage = startUsage("watch", { env: page.env, storage: storage("off"), site: page.site });
  await usage.ready;
  assert.equal(page.env.storage().getItem(VISITOR_KEY), null);
  assert.deepEqual(await page.sent(), []);
});

test("where storage is refused there is no visitor id (and no session id in its place)", async () => {
  const page = fakeEnv({ site: ON });
  page.env.storage = () => {
    throw new Error("storage refused");
  };
  const usage = startUsage("watch", { env: page.env, storage: storage(), site: page.site });
  await usage.ready;
  page.hide();
  const batches = await page.sent();
  assert.ok(batches.length > 0);
  assert.deepEqual(
    await visitorsOf(page.sent),
    batches.map(() => undefined),
  );
});
