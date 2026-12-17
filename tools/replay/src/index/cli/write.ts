// replay index <out root> [--content DIR] [--generated ISO-TIME]
// Writes <out root>/replays/index.json, the paged list replays/list.json and its pages
// (list.ts), replays/<replay id>.json and (with --content, the store holding the maps'
// files) replays/thumbs/<map>.jpg for every recording under <out root>/recordings/
// (docs/pipeline.md, "The index"). --generated: the index's time (default: now).
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { writeSiteIndex } from "../site.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { content: { type: "string" }, generated: { type: "string" } },
  });
  const [site] = positionals;
  if (!site)
    throw new ExitError("usage: replay index <out root> [--content DIR] [--generated ISO-TIME]");
  const index = await writeSiteIndex({
    site,
    content: values.content ?? null,
    generated: values.generated ?? new Date().toISOString(),
  });
  for (const r of index.replays)
    console.log(
      `${r.id} ${r.map} ${r.teams.map((t) => t.length).join("v")} interest ${r.interest}`,
    );
  console.log(`${index.replays.length} replays in ${site}/replays/index.json`);
}
