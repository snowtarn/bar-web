import assert from "node:assert/strict";
import { test } from "node:test";
import {
  judgeCloseUp,
  judgeEcho,
  judgeModelCloseUp,
  judgeOverview,
  judgePlayback,
  movedBetween,
} from "./checks.mjs";

const RED = [1, 0, 0];
const BLUE = [0, 0, 1];

// An overview summary as session.mjs makes it, good unless overridden.
function overview(changes = {}) {
  const census = {
    pixels: 1000,
    terrain: 600,
    water: 50,
    units: 20,
    markers: 20,
    unitsByTeam: { 0: 20, 1: 20 },
    markersByTeam: { 0: 10, 1: 10 },
    ...changes.census,
  };
  const teamColours = changes.teamColours ?? [
    { team: 0, pixels: 20, seen: [0.5, 0, 0], expected: RED, match: 1 },
    { team: 1, pixels: 20, seen: [0, 0, 0.5], expected: BLUE, match: 1 },
  ];
  return { textureDifference: 30, textureVariety: 200, ...changes, census, teamColours };
}

const ALL = { textured: true, water: true, markers: true };

test("a textured overview with water, markers and two team colours passes", () => {
  assert.deepEqual(judgeOverview(overview(), ALL).problems, []);
});

test("too little terrain fails", () => {
  const [problem] = judgeOverview(overview({ census: { terrain: 10 } }), ALL).problems;
  assert.match(problem, /terrain covers 1.00%/);
});

test("terrain that looks the same with and without the texture fails", () => {
  const [problem] = judgeOverview(overview({ textureDifference: 1 }), ALL).problems;
  assert.match(problem, /differs from the untextured by only 1.0/);
});

test("a texture of a few colours fails", () => {
  const [problem] = judgeOverview(overview({ textureVariety: 3 }), ALL).problems;
  assert.match(problem, /only 3 distinct colours/);
});

test("no water fails on a map with water, not on one without", () => {
  const dry = overview({ census: { water: 0 } });
  assert.match(judgeOverview(dry, ALL).problems[0], /water covers 0.00%/);
  assert.deepEqual(judgeOverview(dry, { ...ALL, water: false }).problems, []);
});

test("markers of one team only fail when markers are expected", () => {
  const few = overview({ census: { markersByTeam: { 0: 3 } } });
  assert.match(judgeOverview(few, ALL).problems[0], /markers of 1 team/);
});

test("a team drawn in another colour fails", () => {
  const wrong = overview({
    teamColours: [
      { team: 0, pixels: 20, seen: [0, 0, 0.5], expected: RED, match: 0 },
      { team: 1, pixels: 20, seen: [0, 0, 0.5], expected: BLUE, match: 1 },
    ],
  });
  const problems = judgeOverview(wrong, ALL).problems;
  assert.match(problems[0], /team 0 is drawn/);
  assert.match(problems[1], /only 1 team/);
});

test("teams with too few pixels are not judged by colour", () => {
  const few = overview({
    teamColours: [
      { team: 0, pixels: 20, seen: RED, expected: RED, match: 1 },
      { team: 1, pixels: 20, seen: BLUE, expected: BLUE, match: 1 },
      { team: 2, pixels: 3, seen: RED, expected: BLUE, match: 0 },
    ],
  });
  assert.deepEqual(judgeOverview(few, ALL).problems, []);
});

test("a close-up without the unit fails", () => {
  const [problem] = judgeCloseUp({ pixels: 1000, units: 1 }).problems;
  assert.match(problem, /the unit covers 0.10%/);
});

const written = { sequence: 4, position: [1, 2, 3], target: [4, 5, 6], fovY: 0.7 };

test("an echo of the written camera passes", () => {
  const echo = {
    sequence: 8,
    frame: 90,
    inputSequence: 4,
    position: [1, 2, 3],
    target: [4, 5, 6],
    fovY: 0.7,
  };
  assert.deepEqual(judgeEcho(written, echo), []);
});

test("an echo of an older camera fails", () => {
  const echo = {
    sequence: 6,
    frame: 80,
    inputSequence: 2,
    position: [1, 2, 3],
    target: [4, 5, 6],
    fovY: 0.7,
  };
  assert.equal(judgeEcho(written, echo).length, 1);
});

const state = (wantedSpeed, paused) => ({ wantedSpeed, paused });

test("speed, pause and resume applied pass", () => {
  const playback = {
    speed: { wanted: 2, state: state(2, false) },
    pause: { state: state(2, true), framesWhilePaused: 0 },
    resumed: { state: state(50, false) },
  };
  assert.deepEqual(judgePlayback(playback), []);
});

test("frames simulated while paused, or no answer, fail", () => {
  const playback = {
    speed: { wanted: 2, state: null },
    pause: { state: state(2, true), framesWhilePaused: 30 },
    resumed: { state: state(2, true) },
  };
  assert.equal(judgePlayback(playback).length, 3);
});

test("counts the units that moved, among those alive at both times", () => {
  const before = new Map([
    [1, [0, 0]],
    [2, [5, 5]],
    [3, [0, 0]],
  ]);
  const after = new Map([
    [1, [10, 0]],
    [2, [5, 5.5]],
    [4, [9, 9]],
  ]);
  assert.equal(movedBetween(before, after), 1);
});

test("a close-up's model pixels count as the unit", () => {
  assert.deepEqual(judgeCloseUp({ pixels: 1000, units: 0, models: 50 }).problems, []);
});

// A model close-up as session.mjs summarises it, good unless overridden.
function modelCloseUp(changes = {}) {
  return {
    census: { pixels: 1000, models: 100, units: 0, ...changes.census },
    masked: { colour: [0.5, 0, 0], pixels: 40, ...changes.masked },
    expected: RED,
    match: changes.match ?? 1,
  };
}

test("a unit drawn as its model in its team's colour passes", () => {
  assert.deepEqual(judgeModelCloseUp(modelCloseUp()).problems, []);
});

test("a close-up without model pixels fails", () => {
  const [problem] = judgeModelCloseUp(modelCloseUp({ census: { models: 0 } })).problems;
  assert.match(problem, /model covers 0.00%/);
});

test("too few team-coloured pixels fail", () => {
  const [problem] = judgeModelCloseUp(modelCloseUp({ masked: { pixels: 3 } })).problems;
  assert.match(problem, /only 3 team-coloured/);
});

test("team-coloured pixels of another colour fail", () => {
  const [problem] = judgeModelCloseUp(modelCloseUp({ match: 0.5 })).problems;
  assert.match(problem, /team colour is drawn/);
});
