import assert from "node:assert/strict";
import { test } from "node:test";
import { createWarmer, MODELS_BATCH, warmRequest, warmShare } from "./warm-up.mjs";

const battle = (map) => ({ game: "Beyond All Reason test-1", map });
const request = (map) =>
  warmRequest({
    manifest: "/m.json",
    arch: "wasm64",
    content: "https://data/c",
    battle: battle(map),
  });

class FakeWorker {
  constructor(made) {
    made.push(this);
    Object.assign(this, { posted: [], terminated: false });
  }
  postMessage(message) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

test("a warm-up asks for the battle's game and map by name, from the content store", () => {
  const asked = warmRequest({
    manifest: "/m.json",
    arch: "wasm64",
    content: "https://data/c",
    fallbacks: ["https://other/c"],
    origins: ["https://site", "https://data"],
    battle: battle("Hooked 1.1.1"),
  });
  assert.equal(asked.warm, true);
  assert.deepEqual(asked.origins, ["https://site", "https://data"]);
  assert.deepEqual(asked.handover.battle, battle("Hooked 1.1.1"));
  assert.deepEqual(asked.source, {
    kind: "http",
    base: "https://data/c",
    fallbacks: ["https://other/c"],
  });
});

test("one warm-up per battle; another map's replaces the running one", () => {
  const made = [];
  const warmer = createWarmer(() => new FakeWorker(made));
  warmer.warm(request("Hooked 1.1.1"));
  warmer.warm(request("Hooked 1.1.1"));
  assert.equal(made.length, 1);
  warmer.warm(request("Sertaleina_v9.2"));
  assert.equal(made.length, 2);
  assert.equal(made[0].terminated, true);
});

test("the worker's answer is told and the worker ends", () => {
  const made = [];
  const answers = [];
  const warmer = createWarmer(
    () => new FakeWorker(made),
    (answer) => answers.push(answer),
  );
  warmer.warm(request("Hooked 1.1.1"));
  made[0].onmessage({ data: { phase: "content" } });
  made[0].onmessage({ data: { done: { warmed: { files: 4000 } } } });
  assert.deepEqual(answers, [{ warmed: { files: 4000 } }]);
  assert.equal(made[0].terminated, true);
});

const download = (batch, plannedBytes, receivedBytes, reusedBytes = 0) => ({
  progress: { phase: "download", batch, plannedBytes, receivedBytes, reusedBytes },
});

test("nothing is told before the game's plan: the engine's few files would fill the share", () => {
  const batches = new Map();
  assert.equal(warmShare(batches, download(1, 100, 100)), null);
  assert.equal(warmShare(batches, { plan: { lazy: true, backgroundBytes: 900 } }), 10);
});

test("the download's share is over all its batches, stored files counted done", () => {
  const batches = new Map();
  assert.equal(warmShare(batches, { phase: "content" }), null);
  warmShare(batches, { plan: { lazy: false } });
  assert.equal(warmShare(batches, download(0, 100, 50, 100)), 75);
  assert.equal(warmShare(batches, download(1, 200, 0)), 37);
  assert.equal(warmShare(batches, download(1, 200, 200)), 87);
  assert.equal(warmShare(batches, { done: { warmed: {} } }), 100);
});

test("the models named by the plan count from the start, so the share does not wait at 99", () => {
  const batches = new Map();
  assert.equal(warmShare(batches, { plan: { lazy: true, backgroundBytes: 300 } }), 0);
  assert.equal(warmShare(batches, download(0, 100, 100)), 25);
  assert.equal(warmShare(batches, download(MODELS_BATCH, 300, 150)), 62);
  assert.equal(warmShare(batches, download(MODELS_BATCH, 300, 300)), 99);
});

test("the share is told as it rises, never falling back", () => {
  const made = [];
  const shares = [];
  const warmer = createWarmer(
    () => new FakeWorker(made),
    () => {},
    (share) => shares.push(share),
  );
  warmer.warm(request("Hooked 1.1.1"));
  for (const data of [
    { plan: { lazy: false } },
    download(0, 100, 60),
    download(1, 300, 0),
    download(1, 300, 300),
  ])
    made[0].onmessage({ data });
  made[0].onmessage({ data: { done: { warmed: {} } } });
  assert.deepEqual(shares, [0, 60, 90, 100]);
});
