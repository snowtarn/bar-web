import assert from "node:assert/strict";
import { test } from "node:test";
import { createLine } from "./line.mjs";
import { readSnapshotApart } from "./snapshot-reader.mjs";

const WANTED = { url: "x", bytes: 10 };

// A reader's worker that says `messages` once it is asked, or fails to load.
function fakeReader({ messages = [], broken = false }) {
  const reader = {
    asked: null,
    ended: false,
    postMessage(message) {
      reader.asked = message;
      queueMicrotask(() => {
        for (const data of messages) reader.onmessage({ data });
        if (broken) reader.onerror({ preventDefault() {} });
      });
    },
    terminate() {
      reader.ended = true;
    },
  };
  return reader;
}

async function readWith(reader, options = {}) {
  const failures = [];
  const came = [];
  const snapshot = await readSnapshotApart(WANTED, (error) => failures.push(error.message), {
    line: createLine(),
    onRead: (...read) => came.push(read),
    makeWorker: () => reader,
    ...options,
  });
  assert.ok(reader.ended);
  return { snapshot, failures, came };
}

test("the snapshot comes from the worker, which then ends", async () => {
  const messages = [{}, { came: 4, all: 10 }, { came: 10, all: 10 }, { snapshot: "state" }];
  const reader = fakeReader({ messages });
  const { snapshot, failures, came } = await readWith(reader, { small: true });
  assert.equal(snapshot, "state");
  assert.deepEqual(failures, []);
  assert.deepEqual(came, [
    [4, 10],
    [10, 10],
  ]);
  assert.deepEqual(reader.asked, { wanted: WANTED, small: true });
});

test("a snapshot that cannot be used is told and gives none", async () => {
  const reader = fakeReader({ messages: [{ failure: "it arrived damaged" }] });
  const { snapshot, failures } = await readWith(reader);
  assert.equal(snapshot, null);
  assert.deepEqual(failures, ["it arrived damaged"]);
});

test("a worker that does not load gives none", async () => {
  const { snapshot, failures } = await readWith(fakeReader({ broken: true }));
  assert.equal(snapshot, null);
  assert.match(failures[0], /did not load/);
});

test("a snapshot that is no longer wanted ends the worker", async () => {
  const control = new AbortController();
  const reading = readWith(fakeReader({}), { signal: control.signal });
  control.abort();
  assert.match((await reading).failures[0], /no longer wanted/);
});

test("a download that stands still is given up", async () => {
  const { failures } = await readWith(fakeReader({}), { line: createLine({ stallMs: 5 }) });
  assert.match(failures[0], /no bytes/);
});
