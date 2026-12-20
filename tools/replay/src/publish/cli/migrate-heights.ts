// replay migrate-heights <root> [--roll-back] (bucket-root.ts: the root, the recordings, --dry-run)
// Moves published recordings of format version 5 to the map's height files of version 6
// (migrate-heights.ts), in new files only; --roll-back puts their old manifests back.
// The last line on the standard output is a JSON summary:
// {"migrateHeights": {"dryRun", "rollBack", "changed": [...], "left": [...]}}

import { parseArgs } from "node:util";
import { migrateHeights, rollBack } from "../migrate-heights.ts";
import { log, ROOT_OPTIONS, ROOT_USAGE, rootAndRecordings } from "./bucket-root.ts";

const USAGE = `usage: replay migrate-heights ${ROOT_USAGE} [--roll-back]`;

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...ROOT_OPTIONS, "roll-back": { type: "boolean" } },
  });
  const { store, recordings } = await rootAndRecordings(values, positionals, USAGE);
  const rollBackAsked = values["roll-back"] === true;
  const change = rollBackAsked ? rollBack : migrateHeights;
  const summary = {
    dryRun: values["dry-run"] === true,
    rollBack: rollBackAsked,
    changed: [] as string[],
    left: [] as string[],
  };
  for (const recording of recordings) {
    const changed = await change(store, recording);
    (changed ? summary.changed : summary.left).push(recording);
    log(`${recording}: ${changed ? (rollBackAsked ? "rolled back" : "moved") : "left as it is"}`);
  }
  process.stdout.write(`${JSON.stringify({ migrateHeights: summary })}\n`);
}
