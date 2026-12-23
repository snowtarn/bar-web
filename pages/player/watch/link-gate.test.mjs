import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { LinkGate, recordingTransfers, streamAhead, streamShort } from "./link-gate.mjs";

mock.timers.enable({ apis: ["setTimeout"] });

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

// Asks for files of these sizes at "model" rank, named by their place.
function askModels(gate, sizes) {
  for (const [i, size] of sizes.entries()) gate.at("model")(`m${i}`, { size });
}

test("until the stream is ahead small files go together up to about a round trip's bytes", async () => {
  const net = fakeFetch();
  askModels(new LinkGate(net.fn), [40_000, 40_000, 3_000]);
  await settle();
  assert.deepEqual(urlsOf(net), ["m0", "m1"]);
  net.open[0].answer();
  await settle();
  assert.deepEqual(urlsOf(net), ["m0", "m1", "m2"]);
});

test("while the stream is short only one is under way", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ short: true });
  gate.fetch("a");
  gate.fetch("b");
  await settle();
  assert.deepEqual(
    net.open.map((r) => r.url),
    ["a"],
  );
  gate.setStream({ ahead: true });
  await settle();
  assert.equal(net.open.length, 2);
});

test("the best rank waiting goes first, sound files last", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ short: true });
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
  gate.setStream({ short: true });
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
  gate.setStream({ short: true });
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

const urlsOf = (net) => net.open.map((r) => r.url);

test("small files go beside two large ones, up to six", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ ahead: true });
  for (const u of ["sheet", "ground", "map"]) gate.fetch(u, { size: 4_000_000 });
  for (let i = 0; i < 7; i++) gate.fetch(`icon${i}`, { size: 3_000 });
  await settle();
  const icons = [0, 1, 2, 3, 4, 5].map((i) => `icon${i}`);
  assert.deepEqual(urlsOf(net), ["sheet", "ground", ...icons]);
  assert.equal(net.open[0].init.size, undefined);
});

test("a large file waits while a model does", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ ahead: true });
  askModels(gate, Array(7).fill(3_000));
  gate.fetch("sheet", { size: 4_000_000 });
  await settle();
  assert.equal(net.open.length, 6);
  net.open[0].answer();
  await settle();
  assert.deepEqual(urlsOf(net).slice(6), ["m6", "sheet"]);
});

test("while the stream is short a small file goes beside a large one under way", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.fetch("ground", { size: 40_000_000 });
  gate.setStream({ short: true });
  askModels(gate, [3_000, 3_000]);
  await settle();
  assert.deepEqual(urlsOf(net), ["ground", "m0"]);
});

test("statistics and cursors, whose sizes are not listed, count as small", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.fetch("ground", { size: 40_000_000 });
  gate.at("side")("stats.json");
  await settle();
  assert.deepEqual(urlsOf(net), ["ground", "stats.json"]);
});

test("small files together stay under their share of the link", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ ahead: true });
  askModels(gate, [150_000, 150_000, 3_000]);
  await settle();
  assert.deepEqual(urlsOf(net), ["m0", "m1"]);
});

test("until the stream is well ahead, a second large file waits and a small one takes its place", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  for (const u of ["sheet", "ground"]) gate.fetch(u, { size: 4_000_000 });
  gate.fetch("icon", { size: 3_000 });
  await settle();
  assert.deepEqual(urlsOf(net), ["sheet", "icon"]);
  gate.setStream({ ahead: true });
  await settle();
  assert.deepEqual(urlsOf(net), ["sheet", "icon", "ground"]);
});

test("the stream is well ahead with ten seconds of the viewer's time held", () => {
  assert.equal(streamAhead(null), false);
  assert.equal(streamAhead({ aheadSeconds: 9.9, speed: 1 }), false);
  assert.equal(streamAhead({ aheadSeconds: 10, speed: 1 }), true);
  assert.equal(streamAhead({ aheadSeconds: 10, speed: 2 }), false);
});

test("while the stream is short a small file waits too", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ short: true });
  for (const u of ["a", "b"]) gate.fetch(u, { size: 3_000 });
  await settle();
  assert.deepEqual(urlsOf(net), ["a"]);
});

test("models go before the icons that waited longer", async () => {
  const net = fakeFetch();
  const gate = new LinkGate(net.fn);
  gate.setStream({ short: true });
  gate.fetch("busy", { size: 3_000 });
  gate.fetch("icon", { size: 3_000 });
  gate.at("model")("model", { size: 40_000 });
  await settle();
  net.open[0].answer();
  await settle();
  assert.deepEqual(urlsOf(net), ["busy", "model"]);
});

// A gate with room for one request: "first" has its headers in, its body is the test's to give
// (body.enqueue, close, error); "second" waits.
async function gateWithOpenBody(init) {
  const asked = [];
  let body;
  const stream = new ReadableStream({ start: (controller) => (body = controller) });
  const gate = new LinkGate(async (url) => {
    asked.push(url);
    return url === "first" ? new Response(stream, init) : new Response("");
  });
  const first = gate.fetch("first");
  gate.fetch("second");
  await settle();
  return { asked, body, first };
}

test("a slot is held until the body is in, though nobody reads it", async () => {
  const { asked, body } = await gateWithOpenBody();
  assert.deepEqual(asked, ["first"]);
  body.close();
  await settle();
  assert.deepEqual(asked, ["first", "second"]);
});

test("a body that fails frees its slot and fails the request", async () => {
  const { asked, body, first } = await gateWithOpenBody();
  body.error(new Error("connection lost"));
  await assert.rejects(first, /connection lost/);
  await settle();
  assert.deepEqual(asked, ["first", "second"]);
});

test("a body that brings nothing for half a minute frees its slot", async () => {
  const { asked, body } = await gateWithOpenBody();
  mock.timers.tick(29_000);
  body.enqueue(new Uint8Array(1));
  await settle();
  mock.timers.tick(29_000);
  await settle();
  assert.deepEqual(asked, ["first"]);
  mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(asked, ["first", "second"]);
});

test("the answer keeps its status, headers and body", async () => {
  const headers = { "content-encoding": "gzip" };
  const { body, first } = await gateWithOpenBody({ status: 404, headers });
  body.enqueue(new TextEncoder().encode("gone"));
  body.close();
  const answer = await first;
  assert.equal(answer.status, 404);
  assert.equal(answer.headers.get("content-encoding"), "gzip");
  assert.equal(await answer.text(), "gone");
});

test("a request that fails frees its slot", async () => {
  const asked = [];
  const gate = new LinkGate(async (url) => {
    asked.push(url);
    throw new Error("offline");
  });
  const both = ["first", "second"].map((url) => gate.fetch(url));
  await Promise.allSettled(both);
  assert.deepEqual(asked, ["first", "second"]);
});
