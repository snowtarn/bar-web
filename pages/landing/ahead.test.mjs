import assert from "node:assert/strict";
import { test } from "node:test";
import { createAhead, upTo } from "./ahead.mjs";

// A fetch that records what was asked and answers when told to.
function fakeFetch({ fail = [] } = {}) {
  const asked = [];
  const waiting = [];
  const fetchFn = (url, init) => {
    asked.push({ url, priority: init?.priority });
    return new Promise((resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      waiting.push(() =>
        resolve({ ok: !fail.includes(url), status: 404, blob: async () => new Blob(["x"]) }),
      );
    });
  };
  const answer = async () => {
    for (const reply of waiting.splice(0)) reply();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { fetchFn, asked, answer };
}

const files = (...urls) => urls.map((url) => ({ url, bytes: 10 }));

test("files are fetched a few at a time, at low priority", async () => {
  const net = fakeFetch();
  const ahead = createAhead({ fetchFn: net.fetchFn, atOnce: 2 });
  ahead.want(files("a", "b", "c"));
  assert.deepEqual(
    net.asked.map((a) => a.url),
    ["a", "b"],
  );
  assert.equal(net.asked[0].priority, "low");
  await net.answer();
  assert.deepEqual(
    net.asked.map((a) => a.url),
    ["a", "b", "c"],
  );
  await net.answer();
  await ahead.idle();
  assert.deepEqual(ahead.stats, { files: 3, bytes: 30, failed: 0, stopped: 0 });
});

test("a newer choice stops what is arriving for the older one", async () => {
  const net = fakeFetch();
  const ahead = createAhead({ fetchFn: net.fetchFn, atOnce: 2 });
  ahead.want(files("code", "old"));
  ahead.want(files("code", "new"));
  await new Promise((r) => setTimeout(r, 0));
  await net.answer();
  await net.answer();
  await ahead.idle();
  assert.equal(ahead.stats.stopped, 1);
  assert.ok(ahead.has("code") && ahead.has("new") && !ahead.has("old"));
});

test("a newer choice replaces what is queued; nothing is fetched twice", async () => {
  const net = fakeFetch();
  const ahead = createAhead({ fetchFn: net.fetchFn, atOnce: 1 });
  ahead.want(files("a", "b"));
  ahead.want(files("a", "c"));
  await net.answer();
  await net.answer();
  await ahead.idle();
  assert.deepEqual(
    net.asked.map((a) => a.url),
    ["a", "c"],
  );
});

test("a file named twice in one wish is fetched once", async () => {
  const net = fakeFetch();
  const ahead = createAhead({ fetchFn: net.fetchFn, atOnce: 1 });
  ahead.want(files("texture", "b", "texture"));
  await net.answer();
  await net.answer();
  await ahead.idle();
  assert.deepEqual(
    net.asked.map((a) => a.url),
    ["texture", "b"],
  );
});

test("a failed file may be asked for again", async () => {
  const net = fakeFetch({ fail: ["a"] });
  const ahead = createAhead({ fetchFn: net.fetchFn });
  ahead.want(files("a"));
  await net.answer();
  await ahead.idle();
  assert.equal(ahead.stats.failed, 1);
  assert.equal(ahead.has("a"), false);
});

test("a file dropped from the queue is fetched when wanted again", async () => {
  const net = fakeFetch();
  const ahead = createAhead({ fetchFn: net.fetchFn, atOnce: 1 });
  ahead.want(files("a", "b"));
  ahead.want(files("c")); // b dropped, c queued behind a
  ahead.want(files("b")); // c dropped
  for (let i = 0; i < 3; i++) await net.answer();
  await ahead.idle();
  assert.deepEqual(
    net.asked.map((a) => a.url),
    ["a", "b"],
  );
});

test("files up to a number of bytes, in order", () => {
  const list = [
    { url: "a", bytes: 10 },
    { url: "b", bytes: 100 },
    { url: "c", bytes: 5 },
  ];
  assert.deepEqual(
    upTo(list, 20).map((f) => f.url),
    ["a"],
  );
  assert.equal(upTo(list, Number.POSITIVE_INFINITY).length, 3);
  assert.equal(upTo(list, 0).length, 0);
});
