import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availableMetrics,
  columnValues,
  graphLines,
  scaled,
  scaleTexts,
  totalSeries,
  valuesAt,
} from "./metrics.mjs";

// A game of 4 one-second bins, two ally teams of one team each.
function stats(extra = {}) {
  return {
    frames: { first: 0, last: 90, perSecond: 30 },
    binFrames: 30,
    teams: [
      { team: 0, allyTeam: 0 },
      { team: 1, allyTeam: 1 },
    ],
    unitsAlive: [
      [1, 2, 3, 4],
      [5, 5, 5, 5],
    ],
    damageTaken: [
      [0, 100, 0, 0],
      [0, 900, 0, 0],
    ],
    ...extra,
  };
}
const ids = (list) => list.map((m) => m.id);

test("only metrics with data are offered", () => {
  assert.deepEqual(ids(availableMetrics(stats())), ["damage", "units"]);
  const more = stats({ series: { metalProduced: [[1], [2]], unitsKilled: [[], []] } });
  assert.deepEqual(ids(availableMetrics(more)), ["damage", "units", "metal"]);
});

test("without spoilers one line of all teams together, with spoilers one per ally team", () => {
  const total = graphLines(stats(), "units", 4, { spoilers: false });
  assert.deepEqual(
    total.lines.map((l) => l.allyTeam),
    [null],
  );
  assert.equal(total.max, 9);
  const each = graphLines(stats(), "units", 4, { spoilers: true });
  assert.deepEqual(
    each.lines.map((l) => l.allyTeam),
    [0, 1],
  );
  assert.deepEqual(each.lines[1].heights, [1, 1, 1, 1]);
});

test("every metric is on a linear scale, all lines to one top", () => {
  const { max, heights } = scaled([
    [0, 5, 10],
    [20, Number.NaN],
  ]);
  assert.equal(max, 20);
  assert.deepEqual(heights[0], [0, 0.25, 0.5]);
  assert.ok(Number.isNaN(heights[1][1]));
});

test("damage is drawn linearly: twice the damage, twice the height", () => {
  const damageTaken = [
    [0, 250, 1000, 0],
    [0, 250, 1000, 0],
  ];
  const { lines } = graphLines(stats({ damageTaken }), "damage", 4, { spoilers: false });
  assert.deepEqual(lines[0].heights, [0, 0.25, 1, 0]);
});

test("a column is the mean of its bins, or the largest for damage; NaN past the data", () => {
  assert.deepEqual([...columnValues([1, 3, 5, 7], 2, 4)], [2, 6]);
  assert.deepEqual([...columnValues([1, 3, 5, 7], 2, 4, { reduce: "max" })], [3, 7]);
  assert.ok(Number.isNaN(columnValues([1], 2, 4)[1]));
});

test("counts per one-second bin are shown per minute", () => {
  const s = stats({ series: { unitsKilled: [[1, 0, 0, 0], []] } });
  assert.equal(valuesAt(s, "kills", 0).total, 60);
});

test("the value at the scrubber: the total and each ally team's", () => {
  const v = valuesAt(stats(), "damage", 45);
  assert.equal(v.total, 1000);
  assert.deepEqual(v.perAlly, [
    { allyTeam: 0, value: 100 },
    { allyTeam: 1, value: 900 },
  ]);
  assert.equal(valuesAt(stats(), "damage", 500).total, null);
  assert.deepEqual([...totalSeries([[1, 2], [3]])], [4, 2]);
});

test("the scale names the graph's top and half of it, and nothing for an empty graph", () => {
  assert.deepEqual(scaleTexts(104_000, "/s"), ["104k/s", "52k/s"]);
  assert.deepEqual(scaleTexts(0, "/s"), ["", ""]);
});
