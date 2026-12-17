// A unit's sensor ranges: from the table built from BAR's unit files (sensor-table.mjs, made by write-sensor-table.ts), else from
// its definition file units/<folder>/<name>.lua where the page can read the game's files.
// The folder is not known from the name, so only arm and cor folders are tried. The file is the
// game's own, before BAR gamedata/alldefs_post.lua.

import { SENSOR_TABLE } from "./sensor-table.mjs";

// "" is units/ itself.
const SUFFIXES = [
  "",
  ...["aircraft", "bots", "gantry", "hovercraft", "seaplanes", "ships", "vehicles"].flatMap((f) => [
    f,
    `${f}/t2`,
  ]),
  ...[
    "landdefenceoffence",
    "landeconomy",
    "landfactories",
    "landutil",
    "seadefence",
    "seaeconomy",
    "seafactories",
    "seautil",
  ].map((f) => `buildings/${f}`),
];

const FACTIONS = ["arm", "cor"];

export function candidatePaths(name) {
  const faction = FACTIONS.find((f) => name.startsWith(f));
  if (!faction) return [];
  return SUFFIXES.map((s) => (s === "" ? `units/${name}.lua` : `units/${faction}${s}/${name}.lua`));
}

const FIELDS = { radardistance: "radar", sonardistance: "sonar", radardistancejam: "jammer" };

// Two tabs deep: the unit's own fields, not a weapon's.
export function parseSensors(text) {
  const sensors = {};
  for (const [, key, value] of text.matchAll(/^\t\t(\w+)\s*=\s*(\d+(?:\.\d+)?)\s*,/gm)) {
    const kind =
      FIELDS[key.toLowerCase()] ?? (key.toLowerCase() === "sightdistance" ? "los" : null);
    if (kind) sensors[kind] = Number(value);
  }
  return sensors;
}

const SCAV = "_scav";

// A scavenger copy `<name>_scav` has its original's ranges.
export function tableSensors(name = "") {
  const original = name.endsWith(SCAV) ? name.slice(0, -SCAV.length) : name;
  return Object.hasOwn(SENSOR_TABLE, original) ? SENSOR_TABLE[original] : null;
}

// sensors(id) is null while being read or when no file was found. Each definition is read once.
export function createSensorLookup(read, defs) {
  const known = new Map();
  const reading = new Set();
  const decode = new TextDecoder();
  async function load(id) {
    for (const path of candidatePaths(defs()[id]?.name ?? "")) {
      const bytes = await read(path).catch(() => null);
      if (bytes) return parseSensors(decode.decode(bytes));
    }
    return null;
  }
  return {
    sensors(id) {
      const listed = tableSensors(defs()[id]?.name);
      if (listed) return listed;
      if (known.has(id)) return known.get(id);
      if (!reading.has(id)) {
        reading.add(id);
        load(id).then((found) => known.set(id, found));
      }
      return null;
    },
  };
}
