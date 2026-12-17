// The maps the skirmish page offers, each asked of a data host: the setup card's list
// (player/skirmish/maps.mjs; their archives and pictures) and the maps of the game's scenarios
// (read from the game in the host's content store, as the page reads them: scenario-files.mjs).
// One HEAD request per file: content/maps/<archive> and replays/thumbs/<slug>.jpg. Run after
// seeding maps and before a deploy, for dev's data host and production's.
// Usage: node player/skirmish/check-maps.ts --data URL    (exit status 1 when a file is missing)
import { parseArgs } from "node:util";
import { mapArchive } from "../data/replay-info.mjs";
import { MAPS, thumbAddress } from "./maps.mjs";
import { scenarioMap } from "./scenario.mjs";
import { SCENARIO_IDS } from "./scenario-catalog.mjs";
import { loadScenarios } from "./scenario-files.mjs";
import { FIXED_SETUP } from "./setup.mjs";

export interface MapFile {
  what: string; // who names it: "list" or "scenario NNN", with the map's name
  url: string;
}

type MapChoice = { name: string; fileName: string };

const mapAt = (data: string, map: MapChoice) =>
  new URL(`content/maps/${mapArchive(map.fileName)}`, data).href;

// The list's files on the data host `data` (a folder address): each map's archive and picture.
export function listFiles(data: string): MapFile[] {
  const thumbs = new URL("replays/thumbs/", data).href;
  return MAPS.flatMap((map: MapChoice) => [
    { what: `list: ${map.name}`, url: mapAt(data, map) },
    { what: `list: ${map.name} (picture)`, url: thumbAddress(thumbs, map) },
  ]);
}

// The scenarios' map archives on the data host `data`, from their tables (id -> table).
export function scenarioFiles(data: string, tables: Record<string, object>): MapFile[] {
  return Object.entries(tables).map(([id, table]) => {
    const map = scenarioMap(table) as MapChoice;
    return { what: `scenario ${id}: ${map.name}`, url: mapAt(data, map) };
  });
}

// Whether the file at `url` is there (HEAD answers 2xx).
async function present(url: string): Promise<boolean> {
  const response = await fetch(url, { method: "HEAD" });
  return response.ok;
}

// The files of `files` the host does not have.
export async function missingFiles(files: MapFile[], isPresent = present): Promise<MapFile[]> {
  const found = await Promise.all(files.map((file) => isPresent(file.url)));
  return files.filter((_, n) => !found[n]);
}

// Every map file the skirmish page needs from the data host `data`; the scenarios that cannot
// be read count as problems.
async function neededFiles(data: string, problems: string[]): Promise<MapFile[]> {
  const source = { kind: "http", base: new URL("content", data).href };
  const tables = await loadScenarios(source, FIXED_SETUP.game, SCENARIO_IDS, (problem: string) =>
    problems.push(problem),
  );
  if (Object.keys(tables).length !== SCENARIO_IDS.length)
    problems.push(`read ${Object.keys(tables).length} of ${SCENARIO_IDS.length} scenarios`);
  return [...listFiles(data), ...scenarioFiles(data, tables)];
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { data: { type: "string" } } });
  if (!values.data) throw new Error("usage: check-maps.ts --data URL");
  const problems: string[] = [];
  const files = await neededFiles(values.data, problems);
  const missing = await missingFiles(files);
  for (const file of missing) problems.push(`missing: ${file.what} ${file.url}`);
  for (const problem of problems) console.log(problem);
  console.log(`${files.length - missing.length} of ${files.length} map files on ${values.data}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
