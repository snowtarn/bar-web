// Made-up data for the interface's demo page and its checks: a game
// of `minutes` with two ally teams, fights at a few moments, markers and chat,
// and a transport that plays it on a clock.

const PER_SECOND = 30;

function fights(bins, peaks) {
  return Array.from({ length: bins }, (_, b) =>
    Math.round(
      peaks.reduce(
        (sum, [at, size, width]) => sum + size * Math.exp(-(((b - at) / width) ** 2)),
        0,
      ),
    ),
  );
}

export function fakeStats(minutes = 20) {
  const bins = minutes * 60;
  const last = bins * PER_SECOND - 1;
  const at = (share) => Math.round(share * bins);
  const growth = (k) => Array.from({ length: bins }, (_, b) => Math.round(5 + k * Math.sqrt(b)));
  return {
    format: "bar-replay-stats",
    version: 1,
    frames: { first: 0, last, perSecond: PER_SECOND },
    binFrames: PER_SECOND,
    teams: [
      { team: 0, allyTeam: 0, name: "Alice" },
      { team: 1, allyTeam: 1, name: "Bob" },
    ],
    unitsAlive: [growth(4), growth(3.5)],
    damageTaken: [
      fights(bins, [
        [at(0.2), 800, 8],
        [at(0.55), 6000, 20],
        [at(0.9), 20000, 30],
      ]),
      fights(bins, [
        [at(0.21), 500, 6],
        [at(0.56), 9000, 25],
        [at(0.88), 30000, 25],
      ]),
    ],
    events: [
      { frame: at(0.35) * PER_SECOND, kind: "tier2", allyTeam: 0, unit: "armalab" },
      { frame: at(0.4) * PER_SECOND, kind: "tier2", allyTeam: 1, unit: "coralab" },
      { frame: at(0.75) * PER_SECOND, kind: "nuke", allyTeam: 1, unit: "corsilo_crblmssl" },
      { frame: at(0.9) * PER_SECOND, kind: "commander-died", allyTeam: 1, unit: "corcom" },
      { frame: at(0.97) * PER_SECOND, kind: "ally-eliminated", allyTeam: 1 },
    ],
    chat: [
      { frame: 60, from: "Alice", to: "all", text: "glhf" },
      { frame: 90, from: "Bob", to: "all", text: "u2" },
      { frame: at(0.56) * PER_SECOND, from: "Bob", to: "allies", text: "big push mid" },
    ],
    unknownMaxHealth: 0,
  };
}

// A playback on a clock: play, pause, speed, seek (taking `seekMs`).
export function fakeTransport(stats, { seekMs = 150 } = {}) {
  const { first, last, perSecond } = stats.frames;
  const state = { frame: first, at: performance.now(), speed: 1, paused: false, seeks: 0 };
  const now = () => {
    if (state.paused) return state.frame;
    const elapsed = (performance.now() - state.at) / 1000;
    return Math.min(last, Math.round(state.frame + elapsed * perSecond * state.speed));
  };
  const rebase = () => {
    state.frame = now();
    state.at = performance.now();
  };
  return {
    first,
    last,
    perSecond,
    rewinds: true,
    state,
    frame: now,
    atEnd: () => now() >= last,
    paused: () => state.paused,
    speed: () => state.speed,
    seeking: () => false,
    setPlayback(speed, paused) {
      rebase();
      state.speed = speed;
      state.paused = paused;
    },
    seek(frame) {
      state.seeks++;
      return new Promise((resolve) =>
        setTimeout(() => {
          state.frame = frame;
          state.at = performance.now();
          resolve();
        }, seekMs),
      );
    },
  };
}

const NAMES = ["Alice", "Bob", "Carol", "Dmitri", "Eve", "Farouk", "Gwendolyn", "Hiro"];
const COLOURS = [
  [0.2, 0.4, 1],
  [1, 0.2, 0.2],
  [0.1, 0.8, 0.3],
  [1, 0.85, 0.1],
  [0.7, 0.3, 1],
  [1, 0.5, 0.1],
  [0.2, 0.9, 0.9],
  [0.6, 0.6, 0.6],
];

const resource = (current, storage, income, expense) => ({
  current,
  storage,
  income,
  expense,
  pull: expense,
});

// `count` teams of one player each in two ally teams (?players=16 on
// the demo page shows a 16-player game's overview), with made-up resources.
export function fakeWorld(count = 2) {
  const ids = Array.from({ length: count }, (_, i) => i);
  const name = (i) => `${NAMES[i % NAMES.length]}${i >= NAMES.length ? `_${i}` : ""}`;
  return {
    teams: ids.map((i) => ({
      id: i,
      allyTeam: i < count / 2 ? 0 : 1,
      colour: COLOURS[i % COLOURS.length],
      name: name(i),
      present: true,
      gaia: false,
      ai: false,
    })),
    players: ids.map((i) => ({ id: i, team: i, spectator: false, present: true, name: name(i) })),
    states: {
      frame: 0,
      teams: ids.map((i) => ({
        present: true,
        dead: i === 3,
        unitCount: 40 + 7 * i,
        metal: resource(100 + 90 * i, 1000 + 200 * (i % 3), 10 + 3 * i, 9 + 2 * i),
        energy: resource(800 + 400 * i, 6000, 200 + 40 * i, 180 + 30 * i),
      })),
    },
  };
}

export function fakeCameras(stats) {
  const samples = [];
  for (let f = 0; f < stats.frames.last; f += 600)
    samples.push([f, 1000 + (f % 4000), 2000, 2500, 0, 100]);
  return {
    format: "bar-replay-cameras",
    version: 1,
    players: [{ player: 0, name: "Alice", team: 0 }],
    samples: { 0: samples },
  };
}

// A stand-in for the page's sound (player/sound/mount-sound.mjs): on, off and
// volumes, nothing played; `silent` until the first tap, as a browser holds it.
export function fakeSound() {
  const settings = { muted: false, musicOn: true, effectsOn: true, master: 0.6, effects: 1 };
  const listeners = new Set();
  let started = false;
  const changed = () => {
    for (const f of listeners) f();
  };
  addEventListener(
    "pointerdown",
    () => {
      started = true;
      changed();
    },
    { capture: true, once: true },
  );
  return {
    get silent() {
      return settings.muted || !started;
    },
    get muted() {
      return settings.muted;
    },
    setMuted(on) {
      settings.muted = on;
      changed();
    },
    volume: (name) => settings[name],
    setVolume(name, value) {
      settings[name] = value;
    },
    isOn: (name) => settings[name],
    setOn(name, on) {
      settings[name] = on;
      changed();
    },
    onChange: (f) => listeners.add(f),
  };
}
