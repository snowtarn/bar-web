// A made-up playback buffer status for the demo page (index.html?connection=S):
// a value with listeners, as the player's `connection` is.

const BASE = {
  state: "playing",
  holding: false,
  speed: 1,
  paused: false,
  visible: true,
  aheadSeconds: 74,
  throughputMbit: 6.8,
  latencyMs: 170,
  needMbit: 0.9,
  heaviest: { frame: 30_600, mbit: 2.0 },
  sustainableSpeed: 4,
  waitSeconds: null,
  inFlight: 1,
  bytesDownloaded: 23.4e6,
  bytesHeld: 9.1e6,
  budgetBytes: 16 * 2 ** 20,
  rebuffers: 0,
  retries: 0,
  lastError: null,
};

const STATES = {
  playing: {},
  buffering: {
    state: "buffering",
    holding: true,
    aheadSeconds: 0.6,
    throughputMbit: 1.3,
    latencyMs: 580,
    needMbit: 1.6,
    sustainableSpeed: 0.5,
    waitSeconds: 6,
    inFlight: 2,
    rebuffers: 1,
  },
  "too-slow": {
    state: "too-slow",
    speed: 2,
    aheadSeconds: 9,
    throughputMbit: 1.1,
    latencyMs: 560,
    needMbit: 1.9,
    sustainableSpeed: 1,
  },
  offline: {
    state: "offline",
    holding: true,
    aheadSeconds: 0,
    retries: 4,
    lastError: "chunks/000214.bin.br: Failed to fetch",
  },
};

export function fakeConnection(name, stats) {
  const { first, last } = stats.frames;
  const middle = Math.round((first + last) / 3);
  const value = {
    ...BASE,
    ...(STATES[name] ?? {}),
    ranges: [
      [first, middle],
      [middle + 3000, middle + 6000],
    ],
  };
  return { value, listen: () => () => {} };
}
