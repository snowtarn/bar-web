import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareWithDemo,
  expectedUntil,
  firstDifference,
  LiveSync,
  parseChecksums,
  percentile,
  reproduces,
  simSummary,
  verify,
} from "./sync-check.mjs";

const checksums = (pairs) => new Map(pairs);

test("checksums are read as hex", () => {
  assert.deepEqual(
    parseChecksums("0 000000ff\n1 1a77cc25\n"),
    checksums([
      [0, 255],
      [1, 0x1a77cc25],
    ]),
  );
});

test("demo comparison counts matches, missing and mismatches", () => {
  const demo = [
    [60, 0, 1],
    [120, 0, 2],
    [180, 0, 3],
  ];
  const result = compareWithDemo(
    checksums([
      [60, 1],
      [120, 99],
    ]),
    demo,
  );
  assert.deepEqual(result, {
    total: 3,
    matched: 1,
    missing: [180],
    mismatched: [120],
    outvoted: [],
  });
});

// Frame 60 as players 0, 1, ... reported it, against our checksum 7.
const against7 = (...reported) =>
  compareWithDemo(
    checksums([[60, 7]]),
    reported.map((checksum, player) => [60, player, checksum]),
  );

test("a player whose own game was out of sync is outvoted by the others", () => {
  const result = against7(7, 7, 99);
  assert.deepEqual(result.outvoted, [[60, 2]]);
  assert.equal(reproduces(result), true);
});

test("we do not reproduce the game when only the player out of sync agrees with us", () => {
  assert.equal(reproduces(against7(7, 99, 99)), false);
});

test("without a majority nobody is outvoted", () => {
  assert.equal(reproduces(against7(7, 99)), false);
});

test("first difference is the lowest frame that differs or is missing", () => {
  assert.equal(
    firstDifference(
      checksums([
        [1, 5],
        [2, 6],
        [3, 7],
      ]),
      checksums([
        [1, 5],
        [2, 9],
      ]),
      10,
    ),
    2,
  );
  assert.equal(
    firstDifference(
      checksums([[1, 5]]),
      checksums([
        [1, 5],
        [2, 6],
      ]),
      10,
    ),
    2,
  );
});

test("frames after the end of the game are not compared", () => {
  assert.equal(
    firstDifference(
      checksums([
        [1, 5],
        [2, 6],
      ]),
      checksums([[1, 5]]),
      1,
    ),
    null,
  );
});

test("percentile is nearest-rank", () => {
  assert.equal(percentile([4, 1, 3, 2], 0.5), 2);
  assert.equal(percentile([4, 1, 3, 2], 0.99), 4);
});

test("sim summary skips frame 0 and frames after the end", () => {
  const csv = "frame,sim_ms\n0,100\n1,1\n2,3\n3,50\n";
  assert.deepEqual(simSummary(csv, 2), { frames: 2, meanMs: 2, p99Ms: 3 });
});

const expected = {
  lastFrame: 120,
  demo: [
    [60, 0, 10],
    [60, 1, 10],
    [120, 0, 20],
  ],
  reference: {
    frames: [
      [60, 10],
      [61, 11],
      [120, 20],
    ],
  },
};

test("a run that reproduces everything is ok", () => {
  const result = verify("60 0000000a\n61 0000000b\n120 00000014\n121 00000099\n", expected);
  assert.equal(result.ok, true);
  assert.deepEqual(result.reference, { compared: 3, firstDifference: null });
});

test("a run that differs from the reference is not ok, even if the demo matches", () => {
  const result = verify("60 0000000a\n61 0000000c\n120 00000014\n", expected);
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems, ["differs from the reference run at frame 61"]);
});

test("a run without checksums is not ok", () => {
  assert.equal(verify("", expected).ok, false);
});

test("a run of the first frames is held only to the checksums before its end", () => {
  const until = expectedUntil({ ...expected, lastFrame: 120 }, 100);
  assert.deepEqual(until.demo, [
    [60, 0, 10],
    [60, 1, 10],
  ]);
  assert.equal(until.lastFrame, 99);
  assert.equal(verify("60 0000000a\n61 0000000b\n", until).ok, true);
  assert.equal(expectedUntil(expected, undefined), expected);
});

// Two players' reports: frame 30 agreed, frame 60 reported differently by each.
const DEMO = [
  [30, 0, 0xaa],
  [30, 1, 0xaa],
  [60, 0, 0xbb],
  [60, 1, 0xbc],
];

test("the live check finds the first frame no player reported our checksum for", () => {
  const sync = new LiveSync(DEMO);
  assert.equal(sync.feed("30 aa\n45 01\n"), null);
  assert.equal(sync.feed("60 bc\n"), null);
  assert.equal(sync.feed("90 00\n"), null);
  assert.equal(new LiveSync(DEMO).feed("30 ab\n60 bd\n"), 30);
});

test("the live check reads a line cut between two reads whole", () => {
  const sync = new LiveSync(DEMO);
  assert.equal(sync.feed("30 a"), null);
  assert.equal(sync.feed("b\n"), 30);
});

test("once out of sync the live check keeps the first frame", () => {
  const sync = new LiveSync(DEMO);
  sync.feed("30 00\n");
  assert.equal(sync.feed("60 00\n"), 30);
});
