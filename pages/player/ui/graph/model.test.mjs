import assert from "node:assert/strict";
import { test } from "node:test";
import {
  eventText,
  intensity,
  legendKinds,
  linearHeights,
  markers,
  nextFight,
  totalDamage,
  writtenCounts,
} from "./model.mjs";

// Statistics of a small game: two ally teams of one team each, bins of 30 frames.
function stats({ damage = [[], []], units = [[], []], events = [] } = {}) {
  const bins = Math.max(...damage.map((d) => d.length), ...units.map((u) => u.length));
  return {
    frames: { first: 0, last: (bins - 1) * 30, perSecond: 30 },
    binFrames: 30,
    teams: [
      { team: 0, allyTeam: 0 },
      { team: 1, allyTeam: 1 },
    ],
    unitsAlive: units,
    damageTaken: damage,
    events,
  };
}

test("the damage of both sides is summed per bin", () => {
  const s = stats({
    damage: [
      [1, 2, 0],
      [0, 3, 4],
    ],
  });
  assert.deepEqual([...totalDamage(s)], [1, 5, 4]);
});

test("heights are on a linear scale, the largest at 1 and none at 0", () => {
  assert.deepEqual(linearHeights([0, 25, 100]), [0, 0.25, 1]);
  assert.deepEqual(linearHeights([0, 0]), [0, 0]);
});

test("a column covering several bins shows their largest value", () => {
  const s = stats({
    damage: [
      [0, 100, 0, 0],
      [0, 0, 0, 25],
    ],
  });
  assert.deepEqual(intensity(s, 2), [1, 0.25]);
});

test("more columns than bins repeat each bin", () => {
  const s = stats({
    damage: [
      [99, 0],
      [0, 0],
    ],
  });
  assert.deepEqual(intensity(s, 4), [1, 1, 0, 0]);
});

test("each event is a marker at its place on the line", () => {
  const events = [
    { frame: 30, kind: "tier2", allyTeam: 0 },
    { frame: 60, kind: "ally-eliminated", allyTeam: 1 },
  ];
  const s = stats({ damage: [[0, 0, 0, 0], []], events });
  assert.deepEqual(
    markers(s).map((m) => [m.kind, m.at, m.label]),
    [
      ["tier2", 30 / 90, "First tier 2 unit"],
      ["ally-eliminated", 60 / 90, "Team eliminated"],
    ],
  );
});

test("the next fight starts after the present one, at the next rise", () => {
  const s = stats({ damage: [[0, 50, 60, 0, 0, 80, 0], []] });
  assert.equal(nextFight(s, 0), 30);
  assert.equal(nextFight(s, 40), 150);
  assert.equal(nextFight(s, 160), null);
});

test("markers of one kind close together are one marker with a count", () => {
  const events = [
    { frame: 30, kind: "nuke", allyTeam: 0 },
    { frame: 33, kind: "nuke", allyTeam: 1 },
    { frame: 36, kind: "nuke", allyTeam: 0 },
    { frame: 90, kind: "nuke", allyTeam: 0 },
  ];
  const s = stats({ damage: [[0, 0, 0, 0], []], events });
  assert.deepEqual(
    markers(s, { mergeWithin: 0.05 }).map((m) => [m.frame, m.count, m.label]),
    [
      [30, 3, "Nuclear launch ×3"],
      [90, 1, "Nuclear launch"],
    ],
  );
});

test("of counts that would print over each other the last one is written", () => {
  const mark = (at, count) => ({ at, count });
  const marks = [mark(0.1, 6), mark(0.5, 2), mark(0.505, 12), mark(0.51, 1), mark(0.9, 3)];
  const written = [...writtenCounts(marks, 0.01)].map((m) => m.count);
  assert.deepEqual(written, [3, 12, 6]);
});

test("a series shorter than the game fills only its part of the line (graphs filled as simulated)", () => {
  const s = stats({
    damage: [[10, 10], []],
    units: [
      [1, 2],
      [1, 2],
    ],
  });
  s.frames.last = 3 * 30; // four bins in the game, two simulated
  assert.deepEqual(intensity(s, 4), [1, 1, 0, 0]);
});

test("merged markers keep their events; an event's label names it, whose, when", () => {
  const nuke = (frame) => ({ frame, kind: "nuke", allyTeam: 0, team: 1 });
  const s = stats({ damage: [[0, 0, 0, 0], []], events: [nuke(30), nuke(31)] });
  const [m] = markers(s, { mergeWithin: 0.1 });
  assert.equal(m.events.length, 2);
  const names = {
    teamName: (t) => `P${t}`,
    allyName: (a) => `Team ${a + 1}`,
    clock: (f) => `${f}f`,
  };
  assert.equal(eventText(nuke(30), names), "Nuclear launch · P1 · 30f");
  assert.equal(
    eventText({ frame: 9, kind: "ally-eliminated", allyTeam: 0 }, names),
    "Team eliminated · Team 1 · 9f",
  );
});

test("the legend names an events file's marks only where there are some", () => {
  const plain = legendKinds(stats()).length;
  const marked = legendKinds(stats({ events: [{ kind: "dear-loss", frame: 0 }] }));
  assert.equal(marked.length, plain + 1);
  assert.deepEqual(marked.at(-1), ["dear-loss", "Expensive loss"]);
});

test("a mark's text says what it is about", () => {
  const names = { teamName: () => "Ann", clock: () => "0:30" };
  const text = eventText({ kind: "dear-loss", what: "Titan", team: 0, frame: 900 }, names);
  assert.equal(text, "Expensive loss, Titan · Ann · 0:30");
});
