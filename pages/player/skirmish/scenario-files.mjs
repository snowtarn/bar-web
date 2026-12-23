// The game's scenarios, read over HTTP from the content store. A local folder source offers none.

import { storeFetch } from "../replay/store-fetch.mjs";
import { gameFiles } from "../viewer/package-files.mjs";
import { scenarioOf, scenarioPath, switchedOff } from "./scenario.mjs";

// Null for one that BAR has switched off.
export async function loadScenario(files, id) {
  const bytes = await files(scenarioPath(id));
  if (!bytes) throw new Error(`the game has no scenario ${id}`);
  const text = new TextDecoder().decode(bytes);
  return switchedOff(text) ? null : scenarioOf(text);
}

// Unreadable scenarios are left out and told to `onProblem`, the free skirmish still plays.
export async function loadScenarios(source, game, ids, onProblem = console.warn) {
  if (source.kind !== "http") return {};
  const loaded = {};
  try {
    const files = await gameFiles(source.base, game, storeFetch(source));
    const skipped = (id) => (problem) => {
      onProblem(`[skirmish] scenario ${id}: ${problem}`);
      return null;
    };
    const tables = await Promise.all(ids.map((id) => loadScenario(files, id).catch(skipped(id))));
    for (const [n, table] of tables.entries()) if (table) loaded[ids[n]] = table;
  } catch (problem) {
    onProblem(`[skirmish] scenarios: ${problem}`);
  }
  return loaded;
}
