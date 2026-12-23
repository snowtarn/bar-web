import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrivals,
  bufferedOverTime,
  bytesFetched,
  heldAhead,
  silentStalls,
  stallCauses,
  type Wait,
} from "./analyse.ts";
import { chunk, fetched, manifestOf, WORLD } from "./testing.ts";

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

test("a file is found by its URL", () => {
  const arrived = arrivals(manifestOf([1000, 2000]), [fetched(chunk(1), 500)]);
  assert.deepEqual([...arrived], [[chunk(1), 500]]);
});

test("held ahead counts the chunks from the play head on that have arrived", () => {
  const m = manifestOf([1, 1, 1]);
  const arrived = new Map([
    [WORLD, 0],
    [chunk(0), 0],
    [chunk(1), 100],
    [chunk(2), 900],
  ]);
  assert.equal(heldAhead(m, arrived, 119, 50), 4); // frames 120..239 of chunk 0
  assert.equal(heldAhead(m, arrived, 119, 200), 12); // and chunk 1
  assert.equal(heldAhead(m, arrived, 119, 1000), 20);
});

test("a chunk whose world file has not arrived is not held", () => {
  assert.equal(heldAhead(manifestOf([1]), new Map([[chunk(0), 0]]), -1, 10), 0);
});

const quietRun = (sizes: number[]) => ({
  manifest: manifestOf(sizes),
  playFrom: 0,
  stalls: [],
  waits: [],
  samples: [],
  resources: [],
});

test("buffered over time counts from the start of play", () => {
  const run = {
    ...quietRun([1, 1]),
    samples: [{ t: 1000, frame: 0 }],
    resources: [fetched(WORLD, 0), fetched(chunk(0), 0)],
  };
  assert.deepEqual(bufferedOverTime(run), [[1, 7.97]]);
});

test("bytes: a chunk fetched twice is a duplicate; a cache hit costs nothing", () => {
  const run = {
    ...quietRun([1, 1, 1]),
    resources: [
      fetched("start.bin.br", 0, 30),
      fetched(WORLD, 0, 50),
      fetched(chunk(0), 0, 500),
      fetched(chunk(0), 10, 0),
      fetched(chunk(1), 20, 700),
      fetched(chunk(1), 30, 700),
      fetched(chunk(2), 40, 60),
    ],
  };
  assert.deepEqual(bytesFetched(run, 300), {
    recording: 2010,
    other: 30,
    duplicate: 700,
    aheadAtEnd: 60,
  });
});

test("a stall during which the status said buffering was shown; one without was silent", () => {
  const stall = (start: number) => ({ start, end: start + 500, frame: 1 });
  const run = {
    ...quietRun([1]),
    stalls: [stall(0), stall(1000)],
    samples: [
      { t: 250, frame: 1, buffer: { state: "buffering", holding: true } },
      { t: 1250, frame: 1, buffer: { state: "playing", holding: false } },
    ],
  };
  assert.deepEqual(silentStalls(run), [stall(1000)]);
});
