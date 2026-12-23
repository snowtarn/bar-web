// A BAR scenario as a skirmish: fills the scenario file's start script placeholders as BAR's
// lobby does. The game's own gadgets place the loadout and apply the rules.
// Ref: BYAR-Chobby gui_scenario_window.lua createstartscript, game modoption_payload.lua

import { luaTable } from "../data/lua-table.mjs";

export const SCENARIO_DIR = "singleplayer/scenarios/";

export const scenarioPath = (id) => `${SCENARIO_DIR}scenario${id}.lua`;

export function scenarioOf(text) {
  const data = luaTable(text);
  for (const field of ["scenarioid", "title", "mapfilename", "startscript", "allowedsides"])
    if (!data[field]) throw new Error(`the scenario file has no ${field}`);
  return data;
}

// BAR switches a scenario off by letting its file return nil, and its lobby leaves it out.
export const switchedOff = (text) => /^return\s+nil\b/m.test(text);

// Why a scenario cannot be played as `choice`, null when it can or none is picked yet.
export function sideMissing(data, choice) {
  if (!data || choice === "random") return null;
  const sides = playableSides(data).map((side) => side.toLowerCase());
  return sides.includes(choice) ? null : "Not in this scenario.";
}

// "Random" is left out, the page draws from the others.
export function playableSides(data) {
  return data.allowedsides.filter((side) => side !== "Random");
}

// The content store keeps "BarR 1.1" as barr_1.1.sd7.
export function scenarioMap(data) {
  return { name: data.mapfilename, fileName: data.mapfilename.toLowerCase().replaceAll(" ", "_") };
}

export function defaultDifficulty(data) {
  const entries = data.difficulties ?? [];
  return entries.find((d) => d.name === data.defaultdifficulty) ?? entries[0] ?? { name: "Normal" };
}

export function base64Json(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

export function scenarioOptions(data, difficulty) {
  return base64Json({
    ...data.scenariooptions,
    version: data.version,
    scenarioid: data.scenarioid,
    difficulty: difficulty.name,
  });
}

function restrictions(unitlimits = {}) {
  const names = Object.keys(unitlimits).sort();
  const lines = names.map((name, n) => `Unit${n}=${name};\nLimit${n}=${unitlimits[name]};\n`);
  return { count: names.length, text: lines.join("") };
}

export function scenarioScript(data, { game, side, playerName, maxUnits }) {
  const difficulty = defaultDifficulty(data);
  const limits = restrictions(data.unitlimits);
  const values = {
    NUMRESTRICTIONS: limits.count,
    RESTRICTEDUNITS: limits.text,
    PLAYERNAME: playerName,
    BARVERSION: game,
    MAPNAME: data.mapfilename,
    PLAYERSIDE: side,
    SCENARIOOPTIONS: scenarioOptions(data, difficulty),
  };
  for (const [key, value] of Object.entries(difficulty))
    if (key !== "name") values[key.toUpperCase()] = value;
  const script = data.startscript.replace(/__([A-Z]+)__/g, (whole, key) => values[key] ?? whole);
  return withModoption(withoutDraft(script), "maxunits", maxUnits);
}

// The draft spawn order refuses every start position until the lobby's draft widgets report,
// and the page has none. Ref: game game_draft_spawn_order.lua
function withoutDraft(script) {
  return withModoption(script, "draft_mode", "disabled");
}

function withModoption(script, key, value) {
  if (value === undefined) return script;
  return script.replace(/(\[modoptions\]\s*\{)/i, `$1\n\t\t${key} = ${value};`);
}
