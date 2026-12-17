// replay assemble <stage dir> --root <out root> --replay <replay file>
//          --pool <BAR content dir> --store <derived files by hash> [--tier NAME=DIR]... [--no-ground]
// Puts a staged replay in place (assemble.ts) and prints what it added as JSON.
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { assemble } from "../assemble.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      root: { type: "string" },
      replay: { type: "string" },
      pool: { type: "string" },
      store: { type: "string" },
      tier: { type: "string", multiple: true },
      "no-ground": { type: "boolean" },
    },
  });
  const [stage] = positionals;
  if (!stage || !values.root || !values.replay || !values.pool || !values.store)
    throw new ExitError(
      "usage: replay assemble <stage dir> --root DIR --replay FILE --pool DIR --store DIR [--tier NAME=DIR]... [--no-ground]",
    );
  const tierDirs = Object.fromEntries(
    (values.tier ?? []).map((t) => t.split("=", 2) as [string, string]),
  );
  const done = await assemble({
    stage,
    tierDirs,
    root: values.root,
    replayFile: values.replay,
    sources: { pool: values.pool, store: values.store },
    leaveOut: values["no-ground"] ? ["ground"] : [],
  });
  const bytes = (entries: { bytes: number }[]) => entries.reduce((n, e) => n + e.bytes, 0);
  console.log(
    JSON.stringify({
      path: done.path,
      files: done.manifest.totals.files,
      bytes: done.manifest.totals.bytes,
      contentFiles: done.manifest.totals.content.files,
      contentBytes: done.manifest.totals.content.bytes,
      contentAddedFiles: done.added.length,
      contentAddedBytes: bytes(done.added),
    }),
  );
}
