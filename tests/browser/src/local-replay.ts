// A recording that a development server serves from a folder, made findable by its replay's
// id: the details file (replays/<id>.json, as `replay index` writes it, tools/replay/src/index/
// entry.ts) the watch page asks for first, which names the recording's manifest. The site's
// data is its own origin then (pages/shared/page-addresses.mjs), so nothing else is needed.
// Usage: node src/local-replay.ts SITE ID FOLDER   (the recording is at /FOLDER/ in SITE)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The details file's content for the recording at `folder` (from the site's root). */
export function localDetails(id: string, folder: string) {
  const url = `../${folder.replace(/^\/|\/$/g, "")}/manifest.json`; // from replays/
  return { id, ahead: [{ kind: "recording", url, bytes: 0 }] };
}

/** Writes replays/<id>.json under `site` for the recording served at /<folder>/. */
export function writeLocalDetails(site: string, id: string, folder: string): void {
  mkdirSync(join(site, "replays"), { recursive: true });
  writeFileSync(
    join(site, "replays", `${id}.json`),
    `${JSON.stringify(localDetails(id, folder))}\n`,
  );
}

if (import.meta.main) {
  const [site, id, folder] = process.argv.slice(2);
  if (!site || !id || !folder) throw new Error("usage: local-replay.ts SITE ID FOLDER");
  writeLocalDetails(site, id, folder);
}
