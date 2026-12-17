// Refreshes maps.json's start boxes from BAR's maps-metadata. To offer a map, add its row to
// maps.json first.
// Usage: node player/skirmish/generate-maps.mjs <map_list.validated.json>

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MAPS_FILE = fileURLToPath(new URL("./maps.json", import.meta.url));
const MAX_TEAMS = 4; // the most the setup card offers

const upToMaxTeams = (set) =>
  Object.fromEntries(Object.entries(set).filter(([teams]) => Number(teams) <= MAX_TEAMS));

export function refreshedMaps(maps, metadata) {
  const entries = Object.values(metadata);
  return maps.map((map) => {
    const entry = entries.find((e) => e.springName === map.name);
    if (!entry?.startboxesSet) throw new Error(`maps-metadata has no start boxes for ${map.name}`);
    return { ...map, startboxesSet: upToMaxTeams(entry.startboxesSet) };
  });
}

function main([metadataFile]) {
  if (!metadataFile) throw new Error("usage: generate-maps.mjs <map_list.validated.json>");
  const metadata = JSON.parse(readFileSync(metadataFile, "utf8"));
  const maps = JSON.parse(readFileSync(MAPS_FILE, "utf8"));
  writeFileSync(MAPS_FILE, `${JSON.stringify(refreshedMaps(maps, metadata), null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
