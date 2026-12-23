// What the render interface does not say of units, where the engine runs: LuaUI names the paralysed
// and cloaked ones and gives what BAR's other bars show (shields, reloads, stockpiles, captures,
// wrecks reclaimed and resurrected),
// four times a second, and the renderer draws them. It draws only what the shown team sees.

import { feature } from "./manifest.mjs";
import { pollEvery } from "./polling.mjs";

const POLL_MS = 250;

const numbers = (text) => (text === "" ? [] : text.split(" ").map(Number));

// The rows of a text of numbers, `width` numbers each.
function rows(text, width) {
  const all = numbers(text);
  return Array.from({ length: all.length / width }, (_, i) =>
    all.slice(i * width, (i + 1) * width),
  );
}

/** The renderer's unit states of LuaUI's answer: "id percent ..." and "id ...". */
export function statesOf({ paralysed, cloaked }) {
  const states = new Map();
  for (const [id, percent] of rows(paralysed, 2))
    states.set(id, { id, paralysis: percent / 100, cloaked: false });
  for (const id of numbers(cloaked))
    states.set(id, { id, paralysis: states.get(id)?.paralysis ?? 0, cloaked: true });
  return [...states.values()];
}

/** The renderer's bars of LuaUI's answer (widgets/luaui-unit-bars.mjs), one unit's in BAR's order. */
export function barsOf({ shields, reloads, stockpiles, captures }) {
  return [
    ...rows(shields, 2).map(([id, percent]) => ({ id, bar: "shield", value: percent / 100 })),
    ...rows(reloads, 3).map(([id, from, until]) => ({ id, bar: "reload", value: [from, until] })),
    ...rows(stockpiles, 2).map(([id, value]) => ({ id, bar: "stockpile", value })),
    ...rows(captures, 2).map(([id, percent]) => ({ id, bar: "capture", value: percent / 100 })),
  ];
}

/** The renderer's bars over wrecks, a wreck's one after the other. */
export function wreckBarsOf({ reclaimed, resurrected }) {
  const bars = [
    ...rows(resurrected, 2).map(([id, percent]) => ({
      id,
      bar: "resurrect",
      value: percent / 100,
    })),
    ...rows(reclaimed, 2).map(([id, percent]) => ({ id, bar: "reclaim", value: percent / 100 })),
  ];
  return bars.sort((a, b) => a.id - b.id);
}

// An enemy's commander shows no health, as in BAR.
export function teachHidingDamage(viewer, gameData) {
  gameData?.units
    .then((units) =>
      viewer.setHidingDamage([...units.values()].filter((u) => u.hidesDamage).map((u) => u.id)),
    )
    .catch(() => {}); // game-data.mjs has kept and logged why
}

function create({ viewer, query, gameData }) {
  teachHidingDamage(viewer, gameData);
  let stopped = false;
  let shown = [];
  let bars = [];
  let wrecks = [];
  const show = (states, unitBars, wreckBars) => {
    shown = states;
    bars = unitBars;
    wrecks = wreckBars;
    viewer.setUnitStates(states);
    viewer.setUnitBars(unitBars);
    viewer.setWreckBars(wreckBars);
  };
  const stopPolling = pollEvery(POLL_MS, async () => {
    const answer = await query("states").catch(() => null);
    if (!stopped && answer) show(statesOf(answer), barsOf(answer), wreckBarsOf(answer));
  });
  return {
    report: () => ({
      paralysed: shown.filter((s) => s.paralysis > 0).map((s) => [s.id, s.paralysis]),
      cloaked: shown.filter((s) => s.cloaked).map((s) => s.id),
      bars: bars.map((b) => [b.id, b.bar, b.value]),
      wrecks: wrecks.map((b) => [b.id, b.bar, b.value]),
    }),
    stop() {
      stopped = true;
      stopPolling();
      show([], [], []);
    },
  };
}

export const unitStates = feature({
  id: "unitStates",
  modes: ["replay", "skirmish"],
  devices: ["desktop", "phone"],
  needs: ["luaData"],
  parts: ["overlay"],
  create,
});
