// replay benchmark [--engine BUILD]... [--runs N] [--from FRAME] [--reference FILE] --out DIR <replay file>
// Plays a benchmark replay (replay benchmark-make) N times with a wasm engine under Node, nothing
// drawn and BAR's widgets off, checks each run's checksums against the replay's, and prints the
// simulation's frames per second and time per frame over the heavy part, with the spread. With
// two or more engines the runs take turns and each is compared with the first.
// replay benchmark --read DIR [--from FRAME] <replay file>
// Prints the same figures of a run already made in a page (DIR: scripts/browser-replay.sh's
// output folder).
//   --engine     a build folder for Node (build-wasm.sh with WASM_ENV=node; repeatable; default
//                WASM_BUILD_DIR, else the kept recorder build)
//   --runs       runs of each engine (default 3)
//   --from       the heavy part's first frame (default 900); it ends with the replay
//   --reference  benchmark-make's checksums: every frame must match, not only the replay's own
//   --out        a new folder: each run's folder, and figures.json with every run's figures
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { barWebRoot, contentDir, resolveReplay } from "../../common/workspace.ts";
import { engineAt, recordingEngine } from "../../record/engine.ts";
import { type Benchmark, figuresIn, playBenchmark } from "../play.ts";
import { figuresLine, runLine, summary } from "../report.ts";

const USAGE =
  "usage: replay benchmark [--engine BUILD]... [--runs N] [--from FRAME] [--reference FILE] --out DIR <replay file> | --read DIR <replay file>";
const SPEED = 1000;

function wholeNumber(text: string): number {
  if (!/^[1-9]\d*$/.test(text)) throw new ExitError(`'${text}' is not a whole number from 1`);
  return Number(text);
}

function parsed(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string", multiple: true },
      runs: { type: "string", default: "3" },
      from: { type: "string", default: "900" },
      reference: { type: "string" },
      out: { type: "string" },
      read: { type: "string" },
    },
  });
}

function benchmarkOf({ positionals, values }: ReturnType<typeof parsed>): Benchmark {
  const [replay] = positionals;
  if (!replay || !values.out) throw new ExitError(USAGE);
  const root = barWebRoot();
  return {
    replay: resolveReplay(replay, root),
    engines: values.engine?.map((build) => engineAt(build)) ?? [recordingEngine()],
    runs: wholeNumber(values.runs),
    from: wholeNumber(values.from),
    speed: SPEED,
    ...(values.reference ? { reference: resolve(values.reference) } : {}),
    content: contentDir(root),
    root,
    out: resolve(values.out),
  };
}

function printRead(dir: string, replay: string | undefined, from: number): void {
  if (!replay) throw new ExitError(USAGE);
  console.log(figuresLine(figuresIn(dir, resolveReplay(replay), from)));
}

export async function run(args: string[]): Promise<void> {
  const options = parsed(args);
  const { read, from } = options.values;
  if (read) return printRead(read, options.positionals[0], wholeNumber(from));
  const benchmark = benchmarkOf(options);
  for (const [i, { build }] of benchmark.engines.entries())
    console.log(`engine ${i + 1}: ${build}`);
  const played = await playBenchmark(benchmark, (one) => console.log(runLine(one)));
  writeFileSync(join(benchmark.out, "figures.json"), `${JSON.stringify(played, null, 1)}\n`);
  console.log(["", ...summary(played)].join("\n"));
}
