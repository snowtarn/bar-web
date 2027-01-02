import assert from "node:assert/strict";
import { test } from "node:test";
import { ByteReader, ByteWriter } from "./bytes.mjs";
import {
  Click,
  clickOf,
  decodePart,
  encodePart,
  partArrays,
  playerSeries,
  samplesFor,
  trackIndex,
  trackParts,
} from "./track.mjs";

// Decoded replay messages (player/data/replay-messages.mjs's shape) from short lists.
function messages({ cursors = [], commands = [], marks = [] }) {
  return { chat: [], cameras: [], cursors: cursors.flat(), commands, marks };
}

const roundTrip = (part) => decodePart(encodePart(part), part.firstFrame);

test("varints and signed values read back as written", () => {
  const w = new ByteWriter();
  for (const v of [0, 1, 127, 128, 300, 2 ** 31]) w.varint(v);
  for (const v of [0, -1, 1, -62, 4096, -40000]) w.signed(v);
  const r = new ByteReader(w.finish());
  assert.deepEqual(
    Array.from({ length: 6 }, () => r.varint()),
    [0, 1, 127, 128, 300, 2 ** 31],
  );
  assert.deepEqual(
    Array.from({ length: 6 }, () => r.signed()),
    [0, -1, 1, -62, 4096, -40000],
  );
  assert.ok(r.done);
});

test("orders are clicks of BAR's kinds; a negative id builds", () => {
  assert.equal(clickOf(10), Click.Move);
  assert.equal(clickOf(16), Click.Fight);
  assert.equal(clickOf(20), Click.Attack);
  assert.equal(clickOf(-249), Click.Build);
  assert.equal(clickOf(90), Click.Reclaim);
  assert.equal(clickOf(31337), Click.Other);
});

test("a player's samples and clicks are gathered in frame order", () => {
  const series = playerSeries(
    messages({
      cursors: [
        [5, 1, 100, 200],
        [3, 0, 10, 20],
        [9, 1, 110, 210],
      ],
      commands: [{ frame: 8, player: 1, command: 10, x: 99.6, z: 5.2 }],
      marks: [{ frame: 7, player: 1, x: 50, z: 60, label: "" }],
    }),
  );
  assert.deepEqual([...series.keys()], [0, 1]);
  assert.deepEqual(series.get(1).samples, [
    [5, 100, 200],
    [9, 110, 210],
  ]);
  assert.deepEqual(series.get(1).clicks, [
    [7, Click.Mark, 50, 60],
    [8, Click.Move, 100, 5],
  ]);
});

test("a part holds the sample before it and the one after it", () => {
  const samples = [
    [10, 0, 0],
    [20, 1, 1],
    [30, 2, 2],
    [40, 3, 3],
    [50, 4, 4],
  ];
  assert.deepEqual(samplesFor(samples, 25, 45), samples.slice(1, 5));
  assert.deepEqual(samplesFor(samples, 0, 15), samples.slice(0, 2));
  assert.deepEqual(samplesFor(samples, 45, 100), samples.slice(3, 5));
});

test("a part reads back as it was written, positions off the map's edge included", () => {
  const part = {
    firstFrame: 1920,
    frames: 1920,
    players: [
      {
        player: 3,
        samples: [
          [1900, -62, 4000],
          [1925, 500, 4100],
          [1929, 510, 4090],
        ],
        clicks: [[1926, Click.Attack, 505, 4095]],
      },
    ],
  };
  assert.deepEqual(roundTrip(part), partArrays(part));
  const [p] = roundTrip(part).players;
  assert.equal(p.player, 3);
  assert.deepEqual([...p.frames], [1900, 1925, 1929]);
  assert.deepEqual([...p.xs], [-62, 500, 510]);
  assert.deepEqual([...p.zs], [4000, 4100, 4090]);
  assert.deepEqual([...p.clickFrames], [1926]);
  assert.deepEqual([...p.clickKinds], [Click.Attack]);
  assert.deepEqual([...p.clickXs, ...p.clickZs], [505, 4095]);
});

test("a part with bytes after its last column or of another version is refused", () => {
  const bytes = encodePart({ firstFrame: 0, frames: 10, players: [] });
  assert.throws(() => decodePart(Uint8Array.from([...bytes, 0]), 0), /after its last column/);
  assert.throws(() => decodePart(Uint8Array.from([9, 0]), 0), /version 9/);
});

test("a part that says more samples than it has bytes is refused before room is made", () => {
  const w = new ByteWriter();
  for (const count of [1, 1, 3, 2 ** 40, 0]) w.varint(count); // version 1, one player, number 3
  assert.throws(() => decodePart(w.finish(), 0), /a cursor part of/);
});

test("a replay is cut into parts that cover it to its last frame", () => {
  const series = playerSeries(
    messages({
      cursors: [
        [0, 0, 1, 1],
        [150, 0, 2, 2],
      ],
    }),
  );
  const parts = trackParts(series, 249, 100);
  assert.deepEqual(
    parts.map((p) => [p.firstFrame, p.frames]),
    [
      [0, 100],
      [100, 100],
      [200, 50],
    ],
  );
  // the middle part carries the sample before it; the last carries the last sample
  assert.deepEqual(
    parts.map((p) => p.players[0].samples.map((s) => s[0])),
    [[0, 150], [0, 150], [150]],
  );
  const index = trackIndex(series, 249, parts, 100);
  assert.equal(index.samples, 2);
  assert.deepEqual(index.players, [0]);
  assert.deepEqual(index.parts[2], { file: "cursors/0002.bin.br", firstFrame: 200, frames: 50 });
});
