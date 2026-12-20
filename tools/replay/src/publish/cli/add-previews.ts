// replay add-previews <root> (bucket-root.ts: the root, the recordings, --dry-run)
// Makes the texture previews of published recordings (previews.ts) where they are missing and
// names them in each recording's publish manifest. A folder without a publish manifest (an
// exported watch site's recording/<id>) gets its previews only.
// The last line on the standard output is a JSON summary:
// {"addPreviews": {"dryRun", "changed": [...], "left": [...]}}

import { parseArgs } from "node:util";
import { addPreviews } from "../previews.ts";
import { log, ROOT_OPTIONS, ROOT_USAGE, rootAndRecordings } from "./bucket-root.ts";

const USAGE = `usage: replay add-previews ${ROOT_USAGE}`;

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: ROOT_OPTIONS,
  });
  const { store, recordings } = await rootAndRecordings(values, positionals, USAGE);
  const summary = {
    dryRun: values["dry-run"] === true,
    changed: [] as string[],
    left: [] as string[],
  };
  for (const recording of recordings) {
    const named = await addPreviews(store, recording);
    (named > 0 ? summary.changed : summary.left).push(recording);
    log(`${recording}: ${named > 0 ? `${named} previews named` : "left as it is"}`);
  }
  process.stdout.write(`${JSON.stringify({ addPreviews: summary })}\n`);
}
