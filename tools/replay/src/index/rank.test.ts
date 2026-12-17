import assert from "node:assert/strict";
import { test } from "node:test";
import { compareIn } from "../../../../pages/landing/orders.mjs";
import {
  activityOf,
  bestScore,
  closenessOf,
  interestOf,
  leadChangesOf,
  type Measures,
  measuresOf,
  type RankStats,
  scaled,
  windowMax,
} from "./rank.ts";

// Statistics of a made-up game: one bin per second, two teams on two ally teams.
function stats({
  damage = [[], []] as number[][],
  units = [[], []] as number[][],
  events = [] as { kind: string }[],
}): RankStats {
  return {
    frames: { perSecond: 30 },
    binFrames: 30,
    teams: [{ allyTeam: 0 }, { allyTeam: 1 }],
    unitsAlive: units,
    damageTaken: damage,
    events,
  };
}

const measures = (over: Partial<Measures> = {}): Measures => ({
  dpm: 0,
  peak: 0,
  closeness: 0,
  leadChanges: 0,
  nukes: 0,
  tier3: 0,
  commanders: 0,
  ...over,
});

test("the busiest window is found", () => {
  assert.equal(windowMax([1, 5, 5, 1, 9], 2), 10);
  assert.equal(windowMax([], 3), 0);
});

test("equal armies are close, a stomp is not", () => {
  assert.equal(
    closenessOf([
      [10, 10, 10, 10, 10],
      [10, 10, 10, 10, 10],
    ]),
    1,
  );
  assert.equal(
    closenessOf([
      [10, 10, 10, 10, 10],
      [0, 0, 0, 0, 0],
    ]),
    0,
  );
});

test("a lead changes only past the margin", () => {
  assert.equal(
    leadChangesOf([
      [10, 14, 6, 14],
      [10, 10, 10, 10],
    ]),
    2,
  );
  assert.equal(
    leadChangesOf([
      [10, 10.5, 9.5],
      [10, 10, 10],
    ]),
    0,
  );
});

test("the measures of a game", () => {
  const m = measuresOf(
    stats({
      damage: [new Array(60).fill(10), new Array(60).fill(20)],
      units: [new Array(60).fill(5), new Array(60).fill(5)],
      events: [{ kind: "nuke" }, { kind: "tier3" }, { kind: "commander-died" }],
    }),
  );
  assert.deepEqual(m, {
    dpm: 1800,
    peak: 900,
    closeness: 1,
    leadChanges: 0,
    nukes: 1,
    tier3: 1,
    commanders: 1,
  });
});

test("scaled is a log scale that stops at 1", () => {
  assert.equal(scaled(0, 100), 0);
  assert.equal(scaled(100, 100), 1);
  assert.equal(scaled(1e9, 100), 1);
  assert.ok(scaled(10, 100) > 0.5);
});

test("more fighting, closer games and spectacle are more interesting", () => {
  const long = { durationS: 1200, players: 2 };
  const quiet = interestOf(measures({ dpm: 100 }), long);
  assert.ok(interestOf(measures({ dpm: 10_000 }), long) > quiet);
  assert.ok(interestOf(measures({ dpm: 100, closeness: 0.9 }), long) > quiet);
  assert.ok(interestOf(measures({ dpm: 100, nukes: 3 }), long) > quiet);
});

test("damage counts per player", () => {
  const m = measures({ dpm: 10_000 });
  assert.ok(
    interestOf(m, { durationS: 1200, players: 2 }) >
      interestOf(m, { durationS: 1200, players: 16 }),
  );
});

test("a short game counts less", () => {
  const m = measures({ dpm: 10_000, closeness: 1 });
  const short = interestOf(m, { durationS: 150, players: 2 });
  assert.ok(Math.abs(short * 2 - interestOf(m, { durationS: 600, players: 2 })) <= 0.002);
});

test("interest is between 0 and 1", () => {
  const most = measures({ dpm: 1e9, peak: 1e9, closeness: 1, leadChanges: 9, nukes: 9, tier3: 9 });
  assert.equal(interestOf(most, { durationS: 3600, players: 2 }), 1);
  assert.equal(interestOf(measures(), { durationS: 3600, players: 2 }), 0);
});

test("best halves its interest every week", () => {
  const now = Date.parse("2026-12-08T00:00:00Z");
  assert.equal(bestScore({ date: "2026-12-08T00:00:00Z", interest: 0.8 }, now), 0.8);
  assert.equal(bestScore({ date: "2026-12-01T00:00:00Z", interest: 0.8 }, now), 0.4);
  assert.equal(bestScore({ date: "2026-12-09T00:00:00Z", interest: 0.8 }, now), 0.8);
});

test("activity is 24 levels, the busiest part at the top", () => {
  const damage = new Array(48).fill(0);
  damage[47] = 1000;
  const levels = activityOf(stats({ damage: [damage, []], units: [[], []] }));
  assert.equal(levels.length, 24);
  assert.equal(levels[23], 9);
  assert.equal(levels[0], 0);
});

test("the best order is the landing page's score's order, whatever the day", () => {
  const entry = (id: string, interest: number, date: string) => ({ id, interest, date });
  const varied = [
    entry("a", 0.9, "2026-10-01T00:00:00Z"),
    entry("b", 0.2, "2026-11-30T00:00:00Z"),
    entry("c", 0.5, "2026-11-20T00:00:00Z"),
    entry("d", 0.05, "2026-12-01T00:00:00Z"),
    entry("e", 0, "2026-12-01T00:00:00Z"),
  ];
  const ids = (entries: { id: string }[]) => entries.map((e) => e.id);
  const byKey = ids([...varied].sort(compareIn("best")));
  for (const day of ["2026-12-01", "2026-12-20", "2027-03-01"]) {
    const now = Date.parse(`${day}T00:00:00Z`);
    const byScore = ids([...varied].sort((a, b) => bestScore(b, now) - bestScore(a, now)));
    assert.deepEqual(byKey, byScore, day);
  }
});
