import assert from "node:assert/strict";
import { test } from "node:test";
import { LinkGate, recordingTransfers, streamShort } from "./link-gate.mjs";

// A fetch whose answers the test gives by hand.
function fakeFetch() {
  const open = [];
  const fn = (url, init) => {
    return new Promise((resolve) =>
      open.push({ url, init, answer: () => resolve({ ok: true, url }) }),
    );
  };
  return { fn, open };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("at most two requests are under way; the next waits for one to end", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  for (const u of ["a", "b", "c"]) gate.fetch(u);
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["a", "b"],
  );
  net.open[0].answer();
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["a", "b", "c"],
  );
});

test("while the stream is short only one is under way", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setShort(true);
  gate.fetch("a");
  gate.fetch("b");
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["a"],
  );
  gate.setShort(false);
  await settle();
  assert.equal(net.open.length, 2);
});

test("the best rank waiting goes first, sound files last", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setShort(true);
  gate.at("asset")("busy");
  await settle();
  gate.at("sound")("voice");
  gate.at("asset")("model");
  gate.at("side")("stats");
  gate.at("asset")("icon");
  await settle();
  net.open[0].answer();
  await settle();
  net.open[1].answer();
  await settle();
  net.open[2].answer();
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["busy", "stats", "model", "icon"],
  );
});

test("music waits behind the sound files", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setShort(true);
  gate.at("asset")("busy");
  await settle();
  gate.at("music")("track");
  gate.at("sound")("voice");
  await settle();
  net.open[0].answer();
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["busy", "voice"],
  );
});

test("what the first picture needs is not queued, and counted", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setShort(true);
  gate.fetch("busy");
  await settle();
  gate.at("needed")("minimap", { priority: "high" });
  await settle();
  assert.deepEqual(
    net.open.map((r) => [r.url, r.init.priority]),
    [
      ["busy", "low"],
      ["minimap", "high"],
    ],
  );
  assert.equal(gate.stats.needed, 1);
});

test("requests go at low priority", async () => {
  const net = fakeFetch();
  new LinkGate(net.fn).fetch("a");
  await settle();
  assert.equal(net.open[0].init.priority, "low");
});

test("the stream is short while held, retried or offline", () => {
  assert.equal(streamShort(null), false);
  assert.equal(streamShort({ holding: true, state: "buffering" }), true);
  assert.equal(streamShort({ holding: false, state: "retrying" }), true);
  assert.equal(streamShort({ holding: false, state: "playing" }), false);
});

test("the page's transfers of the recording's files are passed on, no others", () => {
  const entries = [
    { name: "http://x/rec/header.bin.br?sha256=a" },
    { name: "http://x/content/m.gz" },
  ];
  assert.deepEqual(
    recordingTransfers("http://x/rec/", (e) => e.name, entries),
    ["http://x/rec/header.bin.br?sha256=a"],
  );
});

test("the fetch is not called as the gate's method (the browser's fetch refuses another `this`)", async () => {
  const strict = function (url) {
    if (this !== undefined) throw new TypeError("Illegal invocation");
    return Promise.resolve({ ok: true, url });
  };
  const answer = await new LinkGate(strict).fetch("a");
  assert.equal(answer.url, "a");
});
