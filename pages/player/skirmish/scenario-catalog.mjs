// BAR's scenarios as the setup card lists them. The game ships 24 in singleplayer/scenarios/.
// One plays here when the data host holds its map and the site has an engine with its AI,
// unless BAR has switched it off (scenario-files.mjs).

import { mapLabel } from "./maps.mjs";

export const SCENARIO_IDS = Object.freeze(
  Array.from({ length: 24 }, (_, n) => String(n + 1).padStart(3, "0")),
);

const HARDEST = 10; // BAR rates its two benchmarks 15 of 10

// The ids the card lists: easiest first, without the benchmarks. `linked`, a scenario the
// address names, is listed whatever it is.
export function listedScenarios(scenarios, linked = null) {
  const difficulty = (id) => Number(scenarios[id].difficulty);
  return Object.keys(scenarios)
    .filter((id) => difficulty(id) <= HARDEST || id === linked)
    .sort((a, b) => difficulty(a) - difficulty(b) || a.localeCompare(b));
}

const minutes = (seconds) => Math.max(1, Math.round(seconds / 60));

export function scenarioInfo(data) {
  const map = mapLabel(data.mapfilename, data.mapfilename.replaceAll("_", " "));
  const facts = [map, `par ${minutes(data.partime)} min`, `difficulty ${data.difficulty}/10`];
  return { title: data.title, facts: facts.join(" · ") };
}
