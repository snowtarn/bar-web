// The range rings' toggles, remembered on the device and set by the address (`attackrange=0`).
// Defaults follow BAR (gui_defenserange_gl4.lua buttonConfig) except where noted.

import { remember, settingValue } from "../../shared/settings-store.mjs";

// Selected units' and defences' rings on by default: the project owner's decision. Keys are
// versioned so an older stored "off" does not keep them off.
export const RANGE_TOGGLES = Object.freeze([
  {
    name: "attackrange",
    key: "attackrange.v2",
    label: "Attack range",
    fallback: true,
    title: "Weapon range of the selected units",
  },
  {
    name: "defencerange",
    key: "defencerange.v2",
    label: "Enemy defence",
    fallback: true,
    title: "Weapon range of enemy defences",
  },
  {
    name: "allydefence",
    label: "Own defence",
    fallback: false,
    title: "Weapon range of your defences",
  },
  {
    name: "sensorrange",
    key: "sensorrange.v2",
    label: "Sensor ranges",
    fallback: true,
    title:
      "Radar, sonar, jammer and sight range of the selected units (a radar's ring is wide: zoom out)",
  },
  {
    // Off in the replay viewer, under a key of its own: the project owner's decision.
    name: "metalspots",
    label: "Metal spots",
    fallback: true,
    replay: { key: "metalspots.replay", fallback: false },
    title: "Rings round the map's metal spots",
  },
  {
    // Metal values on by default, unlike BAR (showValue = false): the project owner's decision.
    // BAR's saved data must not switch them off at load (barui/option-settings.mjs).
    name: "metalvalues",
    key: "metalvalues.v2",
    label: "Metal values",
    fallback: true,
    title: "The metal each spot gives",
  },
  {
    name: "sensorcover",
    label: "Minimap cover",
    fallback: true,
    title: "Radar and jammer cover on the minimap",
  },
  {
    name: "reclaimfields",
    label: "Reclaim fields",
    engineOnly: true, // recordings have no wreck values
    fallback: true,
    // As in BAR, where only a selected reclaimer or its key brings them up.
    replay: { key: "reclaimfields.replay", fallback: false },
    title: "The metal and energy in wrecks",
  },
  {
    name: "commandernames",
    label: "Commander names",
    replayOnly: true, // in a game BAR's own widget writes them
    fallback: true, // as in BAR
    title: "The players' names over their commanders",
  },
  {
    // BAR's togglelos: starts off each time.
    name: "coverageview",
    label: "Coverage view",
    fallback: false,
    remembered: false,
    menu: false, // BAR's togglelos key does it
    title: "Tint the map by what is in sight and what radar covers",
  },
]);

const ALLOWED = ["0", "1"];

// Sensor ring opacity factors are set from BAR's settings window (barui/option-settings.mjs).
export const SENSOR_KINDS = Object.freeze(["radar", "sonar", "jammer", "los"]);

const keyOf = (toggle) => toggle.key ?? toggle.name;
const kindKey = (side, kind) => `${side}.${kind}`;

// A toggle as the replay viewer has it (its own key and default), or as the games have it.
const forPage = (t, replay) => (replay && t.replay ? { ...t, ...t.replay } : t);

// `replay`: the replay viewer's defaults (useReplayDefaults).
export function rangeSettings({ params, storage, replay = false } = {}) {
  const toggles = RANGE_TOGGLES.filter((t) => replay || !t.replayOnly).map((t) =>
    forPage(t, replay),
  );
  const state = new Map(
    toggles.map((t) => [
      t.name,
      settingValue(
        params ?? new URLSearchParams(),
        { name: t.name, key: keyOf(t), allowed: ALLOWED, fallback: t.fallback ? "1" : "0" },
        t.remembered === false ? null : storage,
      ) === "1",
    ]),
  );
  const listeners = [];
  const opacity = new Map();
  const defenceKinds = new Map(); // "ally.air" -> whether those defences' rings are shown
  return {
    toggles,
    isOn: (name) => state.get(name) === true,
    set(name, on) {
      if (!state.has(name)) throw new Error(`no range setting ${name}`);
      state.set(name, on);
      const toggle = toggles.find((t) => t.name === name);
      if (toggle.remembered !== false) remember(keyOf(toggle), on ? "1" : "0", storage);
      for (const listener of listeners) listener(name, on);
    },
    onChange: (listener) => listeners.push(listener),
    opacity: (kind) => opacity.get(kind) ?? 1,
    setOpacity: (kind, factor) => opacity.set(kind, factor),
    defenceKind: (side, kind) => defenceKinds.get(kindKey(side, kind)) !== false,
    setDefenceKind: (side, kind, on) => defenceKinds.set(kindKey(side, kind), on),
    reset() {
      opacity.clear();
      defenceKinds.clear();
      for (const t of toggles) {
        remember(keyOf(t), null, storage);
        const on = t.fallback;
        if (state.get(t.name) === on) continue;
        state.set(t.name, on);
        for (const listener of listeners) listener(t.name, on);
      }
    },
  };
}

let shared = null;
let replayDefaults = false;

// The replay viewer's pages say so before any feature asks for the settings.
export function useReplayDefaults() {
  replayDefaults = true;
}

export function sharedRangeSettings() {
  shared ??= rangeSettings({
    params: new URLSearchParams(location.search),
    replay: replayDefaults,
  });
  return shared;
}
