// replay repack <published folder>... --root <out root> [--threads N]
// Writes replays published in format 6 again in format 7, from their published folders alone
// (repack.ts): for a replay whose file is gone, so that it cannot be recorded again. The folders
// are recordings/<id>/<engine>/<key> of an out root or a copy of a bucket's, with the map's height
// files in its content/. Prints a line of JSON for each: its new folder and the sizes.
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { repack } from "../repack.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { root: { type: "string" }, threads: { type: "string" } },
  });
  if (positionals.length === 0 || !values.root)
    throw new ExitError("usage: replay repack <published folder>... --root <out root> [options]");
  for (const from of positionals) {
    const threads = values.threads ? Number(values.threads) : undefined;
    const { folder, index, published } = await repack(from, values.root, threads);
    const { files, bytes } = published.totals;
    console.log(JSON.stringify({ folder, frames: index.frames.count, files, bytes }));
  }
}
