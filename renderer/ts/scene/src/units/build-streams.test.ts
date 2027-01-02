import assert from "node:assert/strict";
import { test } from "node:test";
import { BuilderCopy } from "../reader/interface-reader.ts";
import { BuildAction, NO_NANO_PIECE } from "../reader/layout.ts";
import { bytesPerCall, NO_ALLOCATION } from "../testing/alloc-meter.ts";
import { BuildStreams, STREAM_FLOATS, type StreamUnits } from "./build-streams.ts";

// One builder record: unit `id`, team 2, nano pieces as given, target (100, 5, 50) radius 20.
function builders(id: number, action: number, nano: number[]): BuilderCopy {
  const copy = new BuilderCopy(4);
  const pieces = [0, 1, 2, 3].map((k) => nano[k] ?? NO_NANO_PIECE);
  copy.words.set([id, action | (1 << 8) | (nano.length << 16) | (2 << 24)], 0);
  copy.words[2] =
    (pieces[0] as number) |
    ((pieces[1] as number) << 8) |
    ((pieces[2] as number) << 16) |
    ((pieces[3] as number) << 24);
  copy.floats.set([100, 5, 50, 20], 4);
  copy.count = 1;
  return copy;
}

// Unit 7 at (10, 0, 20) turned 90 degrees about y; its piece 3 is 4 along +z in model space.
const s = Math.SQRT1_2;
const PLACE = new Float32Array([10, 0, 20, 0, s, 0, s]);
const UNITS: StreamUnits = {
  place: (id, _alpha, out, at) => {
    if (id !== 7) return false;
    out.set(PLACE, at);
    return true;
  },
  pieceAt: (_id, piece, _alpha, out, at) => {
    if (piece !== 3) return false;
    out.set([0, 0, 4], at);
    return true;
  },
  middle: () => 6,
};

const stream = (b: BuildStreams) =>
  [...b.data.subarray(0, STREAM_FLOATS)].map((v) => Math.round(v * 1e4) / 1e4);

test("a stream starts at the builder's known nano piece, turned with the unit", () => {
  const b = new BuildStreams(4);
  b.build(builders(7, BuildAction.Build, [3, 5]), UNITS, 1);
  // +z turned 90 degrees about y is +x
  assert.deepEqual(stream(b), [14, 0, 20, 2, 100, 5, 50, BuildAction.Build, 20, 7, 0, 1]);
});

test("without known nano pieces it starts at the unit's middle", () => {
  const b = new BuildStreams(4);
  b.build(builders(7, BuildAction.Reclaim, []), UNITS, 1);
  assert.deepEqual(stream(b).slice(0, 4), [10, 6, 20, 2]);
  assert.equal(stream(b)[7], BuildAction.Reclaim);
});

test("a builder that is not alive has no stream", () => {
  const b = new BuildStreams(4);
  b.build(builders(8, BuildAction.Build, [3]), UNITS, 1);
  assert.equal(b.count, 0);
});

// As UNITS, but every piece is known: as far along +z as its number.
const EVERY_PIECE: StreamUnits = {
  ...UNITS,
  pieceAt: (_id, piece, _alpha, out, at) => {
    out[at] = 0;
    out[at + 1] = 0;
    out[at + 2] = piece;
    return true;
  },
};

test("a builder has a stream from each known nano piece, numbered for taking turns", () => {
  const b = new BuildStreams(4);
  b.build(builders(7, BuildAction.Build, [3, NO_NANO_PIECE, 6]), EVERY_PIECE, 1);
  const starts = [0, 1].map((n) => b.data[n * STREAM_FLOATS]);
  const turns = [0, 1].map((n) => [...b.data.subarray(n * STREAM_FLOATS + 9).slice(0, 3)]);
  assert.equal(b.count, 2);
  assert.deepEqual(starts, [13, 16]);
  assert.deepEqual(turns, [
    [7, 0, 2],
    [7, 1, 2],
  ]);
});

test("a record that claims more nano pieces than it holds has no more streams", () => {
  const b = new BuildStreams(4);
  b.build(builders(7, BuildAction.Build, [3, 4, 5, 6, 7, 8]), EVERY_PIECE, 1);
  assert.equal(b.count, 4);
});

test("streams allocate nothing per frame", () => {
  const b = new BuildStreams(4);
  const copy = builders(7, BuildAction.Build, [3, 4, 5, 6]);
  const bytes = bytesPerCall(() => b.build(copy, EVERY_PIECE, 0.5));
  assert.ok(bytes < NO_ALLOCATION, `${bytes} bytes per frame`);
});
