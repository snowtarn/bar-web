import assert from "node:assert/strict";
import { test } from "node:test";
import { createLine } from "../replay/line.mjs";
import { copyMemory, imageParts } from "./image.mjs";
import { fetchSnapshot, snapshotMemory } from "./resume.mjs";

const DEVICE = { arch: "wasm32", small: false };
const IMAGE = new Blob(await imageParts(copyMemory(new Uint8Array(65536).fill(1)), {}));

// A host that sends `body`, and whether the page has ended the download.
function hostOf(body) {
  const host = { ended: () => host.signal.aborted };
  host.fetchFn = async (_url, { signal }) => {
    host.signal = signal;
    return { ok: true, body };
  };
  return host;
}

async function fails(body, options = {}) {
  const host = hostOf(body);
  const failure = await fetchSnapshot("x", DEVICE, { fetchFn: host.fetchFn, ...options }).catch(
    (error) => error,
  );
  assert.ok(host.ended());
  return failure.message;
}

test("a snapshot is read into a new memory", async () => {
  const { memory } = await fetchSnapshot("x", DEVICE, hostOf(IMAGE.stream()));
  assert.equal(new Uint8Array(memory.buffer)[65535], 1);
});

test("a download that breaks off, or is no snapshot, fails", async () => {
  assert.match(await fails(IMAGE.slice(0, 5000).stream()), /ends too early/);
  assert.match(await fails(new Blob(["<!doctype html>"]).stream()), /not a snapshot/);
});

test("a snapshot that is not wanted is not read to its end", async () => {
  const sent = [];
  const body = new ReadableStream({
    pull(controller) {
      sent.push(1);
      controller.enqueue(new Uint8Array(64).fill(0));
    },
  });
  await fails(body);
  assert.ok(sent.length < 5);
  const accept = () => {
    throw new Error("another game");
  };
  assert.match(await fails(IMAGE.stream(), { accept }), /another game/);
});

test("a download that stands still is given up", async () => {
  const line = createLine({ stallMs: 5 });
  assert.match(await fails(new ReadableStream({}), { line }), /no bytes/);
});

test("the memory may grow as far as the engine's own, less where it has to stay small", () => {
  class Memory {
    constructor(descriptor) {
      this.maximum = descriptor.maximum;
    }
  }
  const maximum = (device) => snapshotMemory(65536, device, Memory).maximum;
  assert.equal(maximum({ arch: "wasm64", small: false }), 262144n);
  assert.equal(maximum({ arch: "wasm64", small: true }), 65536n);
  assert.equal(maximum({ arch: "wasm32", small: true }), 65536);
});

test("a start that is no longer wanted ends its download", async () => {
  const stop = new AbortController();
  const body = new ReadableStream({ pull: () => stop.abort() });
  const host = hostOf(body);
  fetchSnapshot("x", DEVICE, { fetchFn: host.fetchFn, signal: stop.signal }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(host.ended());
});
