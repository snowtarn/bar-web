// The interface's state as the embedded player reads it: two sides, Alice against Bob and Carol,
// 10 s of 30 frames, each with a commander, for the tests.

import { Toggle } from "../ui/toggle.mjs";

const stock = (current) => ({ current, storage: 100, income: 2.54, expense: 1 });
const team = (id, allyTeam) => ({
  id,
  allyTeam,
  name: "",
  colour: [1, 0.5, 0],
  present: true,
  ai: false,
});
const state = (metal, dead = false) => ({
  present: true,
  dead,
  unitCount: 1,
  metal: stock(metal),
  energy: stock(metal * 2),
});

const world = (dead) => ({
  teams: [team(0, 0), team(1, 1), team(2, 1)],
  players: ["Alice", "Bob", "Carol"].map((name, id) => ({ name, team: id, spectator: false })),
  states: { windSpeed: 12.34, teams: [state(10), state(20), state(30, dead)] },
});

/** The transport of a recording of the frames 100 to 400, with what was done to it in `done`. */
function fakeTransport(done) {
  const now = { frame: 100, speed: 1, paused: false };
  return {
    first: 100,
    last: 400,
    perSecond: 30,
    now,
    frame: () => now.frame,
    speed: () => now.speed,
    paused: () => now.paused,
    seeking: () => false,
    atEnd: () => now.frame === 400,
    setPlayback: (speed, paused) => done.push(["play", speed, paused]),
  };
}

/** A game of which Bob's camera is known. What commands do to it is listed in `done`. */
export function fakeGame({ carolOut = false } = {}) {
  const done = [];
  const note =
    (name) =>
    (...args) =>
      done.push([name, ...args]);
  const units = { count: 4, id: (i) => i, def: (id) => (id === 3 ? 1 : 0), team: (id) => id % 3 };
  const camera = { target: [0, 0, 0], distance: 900, yaw: 1, pitch: 1 };
  const ctx = {
    world: () => world(carolOut),
    wantedView: -1,
    followed: null,
    cameras: { players: [{ player: 7, team: 1 }], samples: { 7: [[0, 1, 2, 3, 0, 100]] } },
    viewer: {
      camera,
      units,
      unitDefs: [{ commander: true }, { commander: false }],
      mapSize: () => ({ width: 8192, height: 4096 }),
      cameraMoved: note("moved"),
    },
    windKnown: true,
    transport: fakeTransport(done),
    quality: { setting: "auto", choices: ["auto", "low"], choose: note("quality") },
    bar: { seek: note("seek") },
    marks: { set: note("marks") },
    markers: { set: note("markers") },
    extras: { set: note("extras") },
    settings: { spoilers: false },
    seekToggle: new Toggle(),
    stats: {
      teams: [{ team: 1, allyTeam: 1, name: "Bobby" }],
      events: [{ frame: 130, kind: "tier2", team: 1, allyTeam: 1 }],
    },
    followCamera: note("follow"),
    chooseCamera: note("toggle camera"),
    chooseFog: note("toggle fog"),
    toggleFog: note("switch fog"),
    setView: note("view"),
    refillMenu: note("refill"),
  };
  return { ctx, done };
}
