import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../shared/fake-storage.mjs";
import {
  bounded,
  Delivery,
  QUEUE_KEY,
  RATE_LIMIT_RETRY_MS,
  RESEND_GAP_MS,
  RETRIES,
  retryDelay,
  STORED_BATCHES,
  STORED_DAYS,
} from "./delivery.mjs";

const URL = "https://site.example/v1/logs";
const DAY = 24 * 3600 * 1000;
const NOW = 10 * DAY;

// A storage holding the queue `entries`.
const queued = (entries) => memoryStorage({ [QUEUE_KEY]: JSON.stringify(entries) });

// A delivery whose network answers each post with the next of `answers`: a status, "down" (a
// network error) or "never" (no answer: the page goes first). Its posts, beacons and timers are
// kept to look at.
function deliveryWith(answers = [], storage = memoryStorage()) {
  const posts = [];
  const inits = [];
  const beacons = [];
  const timers = [];
  const net = {
    fetch: (_url, init) => {
      posts.push(init.body);
      inits.push(init);
      const answer = answers.shift() ?? 200;
      if (answer === "never") return new Promise(() => {});
      if (answer === "down") return Promise.reject(new TypeError("Failed to fetch"));
      if (typeof answer === "object") return Promise.resolve(answer);
      return Promise.resolve({ status: answer, headers: new Headers() });
    },
    navigator: { sendBeacon: (_url, blob) => beacons.push(blob) > 0 },
  };
  const later = (fn, ms) => timers.push({ fn, ms });
  const delivery = new Delivery(URL, { net, storage: () => storage, now: () => NOW, later });
  return { delivery, posts, inits, beacons, timers, storage };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));
const storedKeys = (storage) => JSON.parse(storage.getItem(QUEUE_KEY) ?? "[]").map((e) => e.key);

test("a batch the endpoint takes is done", async () => {
  const { delivery, posts } = deliveryWith([200]);
  delivery.send("s:0", "b0");
  await settle();
  assert.deepEqual(posts, ["b0"]);
  assert.equal(delivery.pending.size, 0);
});

test("a post carries the site's own cookies, which the dev site's login (Cloudflare Access) needs", async () => {
  const { delivery, inits } = deliveryWith([200]);
  delivery.send("s:0", "b0");
  await settle();
  assert.equal(inits[0].credentials, "same-origin");
});

test("a refusal ends a batch", async () => {
  const { delivery, timers } = deliveryWith([400]);
  delivery.send("s:0", "bad");
  await settle();
  assert.equal(delivery.pending.size, 0);
  assert.deepEqual(timers, []);
});

test("a refused batch is never sent again and does not hold up the next", async () => {
  const { delivery, posts, beacons, storage } = deliveryWith([400, 200]);
  delivery.send("s:0", "bad");
  await settle();
  delivery.send("s:1", "good");
  await settle();
  delivery.leaving();
  assert.equal(delivery.resendStored(), 0);
  assert.deepEqual(posts, ["bad", "good"]);
  assert.deepEqual([beacons, storedKeys(storage)], [[], []]);
});

test("a network error or a server error is tried again, later each time", async () => {
  const { delivery, posts, timers } = deliveryWith(["down", 503, 503, 200]);
  delivery.send("s:0", "b0");
  for (let i = 0; i < 3; i++) {
    await settle();
    timers.at(-1).fn();
  }
  await settle();
  assert.deepEqual(
    timers.map((t) => t.ms),
    [2000, 4000, 8000],
  );
  assert.equal(posts.length, 4);
  assert.equal(delivery.pending.size, 0);
});

test("a rate limit is tried again after the endpoint's Retry-After", async () => {
  const limited = { status: 429, headers: new Headers({ "retry-after": "60" }) };
  const { delivery, posts, timers } = deliveryWith([limited, 200]);
  delivery.send("s:0", "b0");
  await settle();
  assert.deepEqual(
    timers.map((t) => t.ms),
    [60_000],
  );
  timers[0].fn();
  await settle();
  assert.equal(posts.length, 2);
  assert.equal(delivery.pending.size, 0);
});

test("the wait after a rate limit without a Retry-After is a minute", () => {
  assert.equal(retryDelay({ status: 429, retryAfter: null }, 1), RATE_LIMIT_RETRY_MS);
  assert.equal(retryDelay({ status: 429, retryAfter: "30" }, 1), 30_000);
  assert.equal(retryDelay({ status: 503 }, 2), 4000);
  assert.equal(retryDelay(null, 1), 2000);
});

test("after its retries a batch waits for the page's leaving, which stores it", async () => {
  const { delivery, timers, storage } = deliveryWith(Array(RETRIES + 1).fill("down"));
  delivery.send("s:0", "b0");
  for (let i = 0; i < RETRIES; i++) {
    await settle();
    timers.shift().fn();
  }
  await settle();
  assert.deepEqual(timers, []);
  delivery.leaving();
  assert.deepEqual(storedKeys(storage), ["s:0"]);
});

test("leaving stores what is unanswered; an answer after all forgets it", async () => {
  let answer;
  const { delivery, storage } = deliveryWith(["never"]);
  delivery.net.fetch = () => new Promise((resolve) => (answer = resolve));
  delivery.send("s:0", "b0");
  delivery.leaving();
  assert.deepEqual(storedKeys(storage), ["s:0"]);
  answer({ status: 200 });
  await settle();
  assert.equal(storage.getItem(QUEUE_KEY), null);
});

test("a send that fails while the page is away goes by beacon", async () => {
  const { delivery, beacons, timers, storage } = deliveryWith(["down"]);
  delivery.leaving();
  delivery.send("s:1", "b1");
  delivery.leaving();
  await settle();
  assert.equal(beacons.length, 1);
  assert.deepEqual(timers, []);
  assert.deepEqual(storedKeys(storage), ["s:1"]);
});

test("the next page load sends the stored batches again and forgets them once taken", async () => {
  const storage = queued([{ key: "old:3", body: "b3", at: NOW - DAY }]);
  const { delivery, posts } = deliveryWith([200], storage);
  assert.equal(delivery.resendStored(), 1);
  await settle();
  assert.deepEqual(posts, ["b3"]);
  assert.equal(storage.getItem(QUEUE_KEY), null);
});

test("discarding forgets what waits and what is stored", async () => {
  const storage = queued([{ key: "old:3", body: "b3", at: NOW }]);
  const { delivery } = deliveryWith(["never"], storage);
  delivery.send("s:0", "b0");
  delivery.discard();
  delivery.leaving();
  assert.equal(storage.getItem(QUEUE_KEY), null);
});

test("the stored queue keeps the newest, within its count and age", () => {
  const entries = Array.from({ length: 30 }, (_, i) => ({ key: `s:${i}`, body: "x", at: NOW }));
  const old = { key: "old", body: "x", at: NOW - (STORED_DAYS + 1) * DAY };
  const kept = bounded([old, ...entries], NOW);
  assert.equal(kept.length, STORED_BATCHES);
  assert.equal(kept.at(-1).key, "s:29");
});

test("a broken stored queue reads as empty; no storage still sends", async () => {
  const broken = memoryStorage();
  broken.setItem(QUEUE_KEY, "{not json");
  assert.deepEqual(deliveryWith([], broken).delivery.read(), []);
  const { delivery, posts } = deliveryWith([200], null);
  delivery.send("s:0", "b0");
  delivery.leaving();
  await settle();
  assert.equal(posts.length, 1);
});

test("stored batches are sent again one at a time, RESEND_GAP_MS apart", async () => {
  const stored = [0, 1, 2].map((n) => ({ key: `old:${n}`, body: `b${n}`, at: NOW - DAY }));
  const { delivery, posts, timers } = deliveryWith([], queued(stored));
  assert.equal(delivery.resendStored(), 3);
  assert.deepEqual(posts, ["b0"]);
  assert.deepEqual(
    timers.map((t) => t.ms),
    [RESEND_GAP_MS, 2 * RESEND_GAP_MS],
  );
  for (const timer of timers) timer.fn();
  assert.deepEqual(posts, ["b0", "b1", "b2"]);
});
