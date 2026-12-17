import assert from "node:assert/strict";
import { test } from "node:test";
import { totalDamage } from "../ui/graph/model.mjs";
import { LiveStats, liveFeeder, markerEvent } from "./live-stats.mjs";

const TEAMS = [
  { id: 0, allyTeam: 0, name: "A", present: true, gaia: false },
  { id: 1, allyTeam: 1, name: "B", present: true, gaia: false },
  { id: 2, allyTeam: 2, name: "Gaia", present: true, gaia: true },
];

function stats(lastFrame = () => 900) {
  const s = new LiveStats({ lastFrame });
  s.setTeams(TEAMS);
  return s;
}

const states = (frame, a, b) => ({
  frame,
  teams: [
    { team: 0, unitCount: a },
    { team: 1, unitCount: b },
    { team: 2, unitCount: 99 },
  ],
});

test("teams other than Gaia are listed with their ally team", () => {
  assert.deepEqual(stats().result().teams, [
    { team: 0, allyTeam: 0, name: "A" },
    { team: 1, allyTeam: 1, name: "B" },
  ]);
});

test("unit counts land in their second; skipped seconds carry the last count", () => {
  const s = stats();
  s.teamStates(states(0, 1, 1));
  s.teamStates(states(95, 4, 2));
  assert.deepEqual(s.result().unitsAlive, [
    [1, 1, 1, 4],
    [1, 1, 1, 2],
  ]);
});

test("bins not simulated yet stay empty", () => {
  const s = stats();
  s.teamStates(states(30, 2, 2));
  assert.equal(s.result().unitsAlive[0].length, 2);
  assert.equal(s.result().frames.last, 900);
});

test("the line ends where the game is known to end now (a battle watched live grows)", () => {
  let last = 0;
  const s = stats(() => last);
  last = 600;
  assert.equal(s.result().frames.last, 600);
});

test("damage received is the difference of running totals, spread over the seconds between", () => {
  const s = stats();
  s.statistics(30, [{ team: 1, damageReceived: 0 }]);
  s.statistics(90, [{ team: 1, damageReceived: 600 }]);
  const { damageTaken } = s.result();
  assert.deepEqual(damageTaken[1], [0, 300, 300]);
  assert.deepEqual(damageTaken[0], []);
  assert.deepEqual([...totalDamage(s.result())], [0, 300, 300]);
});

test("each change makes a new version and a new result object", () => {
  const s = stats();
  const [v, r] = [s.version, s.result()];
  s.addEvents([{ frame: 10, kind: "nuke", allyTeam: 0, team: 0 }]);
  assert.notEqual(s.version, v);
  assert.notEqual(s.result(), r);
  assert.equal(s.result().events.length, 1);
});

test("the render interface's game events become the graphs' markers", () => {
  const event = (kind, team) => ({ frame: 90, kind, team, allyTeam: 1, def: 3, unitId: 7 });
  assert.deepEqual(markerEvent(event(4, 2)), {
    frame: 90,
    kind: "nuke",
    allyTeam: 1,
    team: 2,
    unitId: 7,
  });
  assert.deepEqual(markerEvent(event(6, 255)), { frame: 90, kind: "ally-eliminated", allyTeam: 1 });
  assert.equal(markerEvent(event(99, 0)), null);
});

test("the feeder reads what is new: teams once, each frame of states and statistics once, events after those seen", () => {
  const live = stats();
  let calls = 0;
  live.statistics = () => calls++;
  const log = [{ frame: 5, kind: 2, team: 0, allyTeam: 0, def: 1, unitId: 2 }];
  const source = {
    teams: () => TEAMS,
    teamStates: () => states(30, 1, 1),
    teamStatistics: () => ({ frame: 30, teams: [] }),
    gameEvents: (from) => ({ count: log.length, lost: 0, events: log.slice(from) }),
  };
  const feed = liveFeeder(source, live);
  feed();
  feed();
  log.push({ frame: 9, kind: 4, team: 1, allyTeam: 1, def: 3, unitId: 0xffffffff });
  feed();
  assert.equal(calls, 1);
  assert.deepEqual(
    live.result().events.map((e) => e.kind),
    ["tier2", "nuke"],
  );
  assert.deepEqual(live.result().unitsAlive[0], [0, 1]);
});

test("the other statistics are kept per ally team and bin, from their running totals", () => {
  const s = stats();
  s.statistics(30, [{ team: 0, damageReceived: 0, metalProduced: 10, unitsKilled: 0 }]);
  s.statistics(90, [{ team: 0, damageReceived: 0, metalProduced: 70, unitsKilled: 2 }]);
  const { series } = s.result();
  assert.deepEqual(series.metalProduced[0], [10, 30, 30]);
  assert.deepEqual(series.unitsKilled[0], [0, 1, 1]);
  assert.deepEqual(series.damageDealt, [[], []]);
});

test("the frames keep their order in stats.json (first, last, perSecond)", () => {
  assert.deepEqual(Object.keys(stats().result().frames), ["first", "last", "perSecond"]);
});
