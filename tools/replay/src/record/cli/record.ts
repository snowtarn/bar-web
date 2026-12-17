// replay record [--work DIR] [--raw-file FILE] [--piece-dump FRAMES] <replay file | id>
// The engine plays the replay with the recorder on and writes the raw recording (record.ts);
// the run's checksums must match the replay's own. A replay id (or a link holding one) names
// a replay `replay fetch` fetched; its game and map come from $BAR_WEB_ROOT/data/content.
//   WASM_BUILD_DIR the engine's wasm build (engine.ts)
//   --work      the engine's run and the verdict (default: a dated folder under runs/)
//   --raw-file  the raw recording (default <work>/raw.gz)
//   --piece-dump  comma-separated frames: at each, the engine's piece transforms go to the engine
//               log (<work>/engine/write-dir/infolog.txt; the renderer's piece fixture, RecorderPieceDump.h)
//   MIN_FREE_GB the memory a run needs available at its start (default 8)
// The same replay and engine give a byte-identical recording.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { barWebRoot, contentDir, resolveReplay } from "../../common/workspace.ts";
import { RAW_EXTENSION, recordingEngine } from "../engine.ts";
import { record } from "../record.ts";

function datedWork(root: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return join(root, "runs", `record-${stamp}`);
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      work: { type: "string" },
      "raw-file": { type: "string" },
      "piece-dump": { type: "string" },
    },
  });
  if (positionals.length !== 1)
    throw new ExitError(
      "usage: replay record [--work DIR] [--raw-file FILE] [--piece-dump FRAMES] <replay>",
    );
  const root = barWebRoot();
  const engine = recordingEngine();
  const work = resolve(values.work ?? datedWork(root));
  mkdirSync(work, { recursive: true });
  await record(
    {
      replay: resolveReplay(positionals[0] as string, root),
      work,
      raw: resolve(values["raw-file"] ?? join(work, `raw.${RAW_EXTENSION}`)),
      engine,
      content: contentDir(root),
      root,
      pieceDump: values["piece-dump"],
    },
    Number(process.env.MIN_FREE_GB ?? 8),
  );
}
