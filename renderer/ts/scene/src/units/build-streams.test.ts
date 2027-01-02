import assert from "node:assert/strict";
import { test } from "node:test";
import { BuilderCopy } from "../reader/interface-reader.ts";
import { BuildAction, NO_NANO_PIECE } from "../reader/layout.ts";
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
const UNITS: StreamUnits = {
  place: (id, _alpha, out, at) => {
    if (id !== 7) return false;
    out.set([10, 0, 20, 0, s, 0, s], at);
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

test("all known nozzles share a builder's emissions even when the stream buffer grows", () => {
  const b = new BuildStreams(1);
  const units: StreamUnits = {
    ...UNITS,
    pieceAt: (_, piece, _alpha, out, at) => {
      if (piece === 5) return false;
      out.set([0, 0, piece], at);
      return true;
    },
  };
  b.build(builders(7, BuildAction.Build, [5, 3, 4, 6]), units, 1);
  assert.equal(b.count, 3);
  for (const [i, x] of [13, 14, 16].entries()) {
    const at = i * STREAM_FLOATS;
    assert.equal(b.data[at], x);
    assert.deepEqual([...b.data.subarray(at + 9, at + 12)], [7, i, 3]);
  }
  b.build(builders(7, BuildAction.Reclaim, [5]), units, 1);
  assert.equal(b.count, 1);
  assert.deepEqual(stream(b).slice(0, 4), [10, 6, 20, 2]);
  assert.deepEqual(stream(b).slice(9), [7, 0, 1]);
});
