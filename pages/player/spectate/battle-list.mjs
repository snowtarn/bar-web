// The lobby's battle list as rows, steps and orders. BAR's lobby names nobody in a room to those
// outside it, and start times are known only for battles seen to start. Ref: tools/bar-net summary.ts

import { clock } from "./live-status.mjs";

// "Beyond All Reason test-32189-2da8472" as "BAR test-32189".
export function gameLabel(game) {
  const found = /^Beyond All Reason (test-\d+)/.exec(game);
  return found ? `BAR ${found[1]}` : game;
}

export function spectatorsText(count) {
  return count === 1 ? "1 spectator" : `${count} spectators`;
}

// `elapsed`: seconds since the list was read.
export function rowOf(battle, elapsed = 0) {
  return {
    id: battle.id,
    title: battle.title,
    map: battle.map,
    engine: battle.engine,
    where: `${battle.map} · ${gameLabel(battle.game)}`,
    who: `${battle.host} · ${battle.slots} slots · ${spectatorsText(battle.spectators)}`,
    time: battle.gameSeconds === undefined ? "" : clock(battle.gameSeconds + elapsed),
    joinable: battle.joinable,
    reason: battle.reason,
  };
}

export function roomRowOf(battle) {
  const lock = battle.passworded ? " · password" : "";
  return {
    id: battle.id,
    title: battle.title,
    map: battle.map,
    where: `${battle.map} · ${gameLabel(battle.game)}`,
    who: `${battle.host} · ${battle.slots} slots · ${spectatorsText(battle.spectators)}${lock}`,
    joinable: battle.playerJoinable,
    reason: battle.playerReason,
  };
}

// The map is left out: the view's picture names it.
export function roomFacts(battle, elapsed = 0) {
  const facts = [
    ["Game", gameLabel(battle.game)],
    ["Host", battle.host],
  ];
  if (battle.running) facts.push(["Running", runningText(battle, elapsed)]);
  facts.push(["Slots", String(battle.slots)], ["Spectators", String(battle.spectators)]);
  if (!battle.running) facts.push(["Players", "shown once you are in the room"]);
  return facts;
}

function runningText(battle, elapsed) {
  if (battle.gameSeconds === undefined) return "since before you logged in";
  return `for ${clock(battle.gameSeconds + elapsed)}`;
}

export function splitBattles(battles) {
  return {
    running: battles.filter((b) => b.running),
    rooms: battles.filter((b) => !b.running),
  };
}

// Leaves out the game time, which moves on without needing a redraw.
export function listKey(battles) {
  return JSON.stringify(
    battles.map((b) => [
      b.id,
      b.title,
      b.map,
      b.spectators,
      b.joinable,
      b.reason,
      b.running,
      b.playerJoinable,
      b.ours === true,
    ]),
  );
}

export const STEPS = [
  { phase: "preparing", text: "Getting the game's files" },
  { phase: "waiting", text: "Waiting for this machine" },
  { phase: "joining", text: "Joining as a spectator" },
  { phase: "ready", text: "Starting the game" },
];

// At "armed" the page's engine connects first, then the lobby asks the autohost to start.
export const CREATE_STEPS = [
  { phase: "opening", text: "Opening your room" },
  { phase: "joining", text: "Joining it" },
  { phase: "room", text: "In the room. Add AIs, invite friends, then start" },
  { phase: "armed", text: "Loading the game" },
];

export const JOIN_STEPS = [
  { phase: "preparing", text: "Getting the game's files" },
  { phase: "joining", text: "Joining the room as a player" },
  { phase: "room", text: "In the room. Press Ready, then start when everyone is ready" },
  { phase: "ready", text: "Game is starting" },
];

export const REJOIN_STEPS = [
  { phase: "preparing", text: "Getting the game's files" },
  { phase: "joining", text: "Joining the room again" },
  { phase: "ready", text: "Back in game" },
];

export function stepStates(phase, steps = STEPS, seconds = 0) {
  const at = steps.findIndex((s) => s.phase === phase);
  return steps.map((step, i) => {
    const state = at < 0 ? "todo" : i < at ? "done" : i === at ? "now" : "todo";
    const text = state === "now" ? withElapsed(step.text, seconds) : step.text;
    return { ...step, text, state };
  });
}

// "text · 1 min 20 s so far", nothing in the first 5 seconds.
export function withElapsed(text, seconds) {
  if (seconds < 5) return text;
  const whole = Math.floor(seconds);
  const time = whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
  return `${text} · ${time} so far`;
}

// A battle's size is its slots, since who plays is unknown. Battles running before the login
// come last by age.
export const ORDERS = {
  spectators: { label: "Most spectators", key: (b) => b.spectators },
  size: { label: "Most player slots", key: (b) => b.slots },
  age: { label: "Running longest", key: (b) => b.gameSeconds ?? -1 },
};

// Ours first, then the ones we may join, then by `order`, largest first.
export function shownBattles(battles, { search = "", order = "spectators" } = {}) {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (b) => words.every((w) => `${b.title} ${b.map}`.toLowerCase().includes(w));
  const key = (ORDERS[order] ?? ORDERS.spectators).key;
  const open = (b) => Number(b.running ? b.joinable : b.playerJoinable);
  return battles
    .filter(matches)
    .toSorted(
      (a, b) =>
        Number(b.ours === true) - Number(a.ours === true) ||
        open(b) - open(a) ||
        key(b) - key(a) ||
        a.id - b.id,
    );
}
