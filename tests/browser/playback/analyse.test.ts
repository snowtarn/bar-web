import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrivals,
  bufferedOverTime,
  bytesFetched,
  chunkFiles,
  heldAhead,
  silentStalls,
  stallCauses,
  type Wait,
} from "./analyse.ts";
import { fetched, manifestOf } from "./testing.ts";

const wait = (kind: Wait["kind"], start: number, end: number): Wait => ({
  kind,
  file: "",
  start,
  end,
});

test("a stall's time goes to the wait that covered it", () => {
  const causes = stallCauses([{ start: 0, end: 100, frame: 1 }], [wait("view", 0, 60)]);
  assert.equal(causes.view, 60);
  assert.equal(causes.idle, 40);
});

test("a wait for bytes inside decoding counts as the wait, the rest as decoding", () => {
  const causes = stallCauses(
    [{ start: 0, end: 100, frame: 1 }],
    [wait("decode", 0, 100), wait("chunk", 20, 50)],
  );
  assert.equal(causes.chunk, 30);
  assert.equal(causes.decode, 70);
});

test("only the part of a wait inside the stall counts", () => {
  const causes = stallCauses([{ start: 100, end: 200, frame: 1 }], [wait("chunk", 0, 150)]);
  assert.equal(causes.chunk, 50);
});

test("chunk files are found by their URL", () => {
  const m = manifestOf([1000, 2000]);
  const arrived = arrivals([fetched("chunks/000001.bin.br", 500)], chunkFiles(m));
  assert.deepEqual([...arrived], [["chunks/000001.bin.br", 500]]);
});

test("held ahead counts the chunks from the play head on that have arrived", () => {
  const m = manifestOf([1, 1, 1]);
  const arrived = new Map([
    ["chunks/000000.bin.br", 0],
    ["chunks/000001.bin.br", 100],
    ["chunks/000002.bin.br", 900],
  ]);
  assert.equal(heldAhead(m, arrived, ["main"], 119, 50), 4); // frames 120..239 of chunk 0
  assert.equal(heldAhead(m, arrived, ["main"], 119, 200), 12); // and chunk 1
  assert.equal(heldAhead(m, arrived, ["main"], 119, 1000), 20);
});

test("a chunk whose track has not arrived is not held", () => {
  const m = manifestOf([1, 1]);
  const arrived = new Map([
    ["chunks/000000.bin.br", 0],
    ["chunks/000000.view.bin.br", 0],
    ["chunks/000001.bin.br", 0],
  ]);
  assert.equal(heldAhead(m, arrived, ["main", "view"], 239, 10), 0);
});

test("buffered over time uses the parts the run fetched", () => {
  const m = manifestOf([1, 1]);
  const run = {
    manifest: m,
    playFrom: 0,
    stalls: [],
    waits: [],
    samples: [{ t: 1000, frame: 0 }],
    resources: [
      fetched("chunks/000000.bin.br", 0),
      fetched("chunks/000001.bin.br", 0),
      fetched("chunks/000000.view.bin.br", 0),
    ],
  };
  assert.deepEqual(bufferedOverTime(run), [[1, 7.97]]);
});

test("bytes: a chunk fetched twice is a duplicate; a cache hit costs nothing", () => {
  const m = manifestOf([1, 1, 1]);
  const run = {
    manifest: m,
    playFrom: 0,
    stalls: [],
    waits: [],
    samples: [],
    resources: [
      fetched("chunks/000000.bin.br", 0, 500),
      fetched("chunks/000000.bin.br", 10, 0),
      fetched("chunks/000001.bin.br", 20, 700),
      fetched("chunks/000001.bin.br", 30, 700),
      fetched("chunks/000002.view.bin.br", 40, 50),
    ],
  };
  assert.deepEqual(bytesFetched(run, 300), {
    chunks: 1900,
    tracks: 50,
    other: 0,
    duplicate: 700,
    aheadAtEnd: 50,
  });
});

test("a stall during which the status said buffering was shown; one without was silent", () => {
  const stall = (start: number) => ({ start, end: start + 500, frame: 1 });
  const run = {
    manifest: manifestOf([1]),
    playFrom: 0,
    waits: [],
    resources: [],
    stalls: [stall(0), stall(1000)],
    samples: [
      { t: 250, frame: 1, buffer: { state: "buffering", holding: true } },
      { t: 1250, frame: 1, buffer: { state: "playing", holding: false } },
    ],
  };
  assert.deepEqual(silentStalls(run), [stall(1000)]);
});
