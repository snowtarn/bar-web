import assert from "node:assert/strict";
import { test } from "node:test";
import { DetailsState, detailsChunkReader, encodeDetailsChunk } from "./details-track.ts";
import type { TrackReader } from "./track-file.ts";
import { encodeViewChunk, ViewState, viewChunkReader } from "./view-track.ts";

// A track chunk's start and every frame, read at once.
const readAll = <F>(r: TrackReader<F>) => ({
  start: r.start,
  frames: Array.from({ length: r.count }, () => r.next()),
});
const decodeViewChunk = (bytes: Uint8Array) => readAll(viewChunkReader(bytes));
const decodeDetailsChunk = (bytes: Uint8Array) => readAll(detailsChunkReader(bytes));

test("a view chunk gives back the state at its start and each frame's changes", () => {
  const start = new ViewState(8, 2);
  start.apply({
    frame: 9,
    teams: [{ allyTeam: 0, flags: Uint32Array.of(2, 15), grid: Uint8Array.of(1, 0), radar: null }],
  });
  const frames = [
    {
      frame: 10,
      teams: [
        { allyTeam: 1, flags: Uint32Array.of(5, 2), grid: null, radar: Uint32Array.of(5, 1, 2, 3) },
      ],
    },
    { frame: 12, teams: [{ allyTeam: 0, flags: null, grid: Uint8Array.of(1, 1), radar: null }] },
  ];
  const decoded = decodeViewChunk(encodeViewChunk(start, 10, 3, frames));
  const played = new ViewState(8, 2);
  played.apply(decoded.start);
  for (const f of decoded.frames) played.apply(f);
  assert.equal(decoded.frames.length, 3);
  assert.deepEqual(Array.from(played.teams[0]?.flags ?? []), [0, 0, 15, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(played.teams[0]?.grid ?? []), [1, 1]);
  assert.equal(played.teams[1]?.flags[5], 2);
  assert.deepEqual(Array.from(played.teams[1]?.radar ?? []), [5, 1, 2, 3]);
});

test("a details chunk gives back every unit's details at its start, the changes and the units gone", () => {
  const start = new DetailsState();
  start.apply({ frame: 0, units: [{ id: 4, bytes: Uint8Array.of(1, 2, 3, 4) }], gone: [] });
  const frames = [
    { frame: 10, units: [{ id: 4, bytes: Uint8Array.of(1, 2, 3, 5, 7, 7, 7, 7) }], gone: [] },
    { frame: 11, units: [], gone: [4] },
  ];
  const decoded = decodeDetailsChunk(encodeDetailsChunk(start, 10, 2, frames));
  assert.deepEqual(Array.from(decoded.start.units[0]?.bytes ?? []), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(decoded.frames[0]?.units[0]?.bytes ?? []), [1, 2, 3, 5, 7, 7, 7, 7]);
  assert.deepEqual(decoded.frames[1]?.gone, [4]);
});

const bits = (x: number) => new Uint32Array(Float32Array.of(x).buffer)[0] as number;
const floats = (words: Uint32Array) =>
  new Float32Array(words.buffer, words.byteOffset, words.length);

test("radar contacts' errors come back within 1/32 elmo in a quantised view chunk", () => {
  const radar = (x: number) => Uint32Array.of(5, bits(x), bits(-x), bits(0.5));
  const frames = [10, 11, 12].map((frame, i) => ({
    frame,
    teams: [{ allyTeam: 0, flags: null, grid: null, radar: radar(3.3 + 0.37 * i) }],
  }));
  const decoded = decodeViewChunk(encodeViewChunk(new ViewState(8, 1), 10, 3, frames, true));
  decoded.frames.forEach((f, i) => {
    const got = floats((f.teams[0]?.radar ?? new Uint32Array(4)).subarray(1));
    const want = floats(radar(3.3 + 0.37 * i).subarray(1));
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs((got[k] as number) - (want[k] as number)) <= 1 / 32);
  });
});

// A details answer from its status: 28 words, a float of health at word 2, then `commands`.
function details(health: number, commands: number[]): Uint8Array {
  const words = new Uint32Array(28 + 8 * commands.length);
  words[0] = 1;
  words[2] = bits(health);
  commands.forEach((c, i) => {
    words[28 + 8 * i] = c;
  });
  return new Uint8Array(words.buffer);
}

test("details come back with floats in their steps and commands after those done", () => {
  const frames = [
    { frame: 10, units: [{ id: 4, bytes: details(100.03, [7, 8, 9]) }], gone: [] },
    { frame: 20, units: [{ id: 4, bytes: details(98.51, [8, 9]) }], gone: [] },
  ];
  for (const quantised of [false, true]) {
    const decoded = decodeDetailsChunk(
      encodeDetailsChunk(new DetailsState(), 10, 11, frames, quantised),
    );
    const last = new Uint32Array(
      (decoded.frames[10]?.units[0]?.bytes ?? new Uint8Array(0)).slice().buffer,
    );
    const health = floats(last)[2] as number;
    assert.ok(quantised ? Math.abs(health - 98.51) <= 1 / 32 : health === Math.fround(98.51));
    assert.deepEqual([last[28], last[36]], [8, 9]);
  }
});
