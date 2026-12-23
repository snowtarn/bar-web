// Plays a benchmark replay with one or more wasm engines under Node, in turns (A, B, A, B), so
// that a machine that slows down or speeds up meanwhile does so for each of them alike. Every run
// must match the checksums the replay carries.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { startScript } from "../../../../pages/player/data/demo.mjs";
import { ExitError } from "../common/exit-error.ts";
import {
  againstDemo,
  againstReference,
  expectedOf,
  lastSharedFrame,
  readChecksums,
} from "../record/checksums.ts";
import { type RecordingEngine, requireSoundNode } from "../record/engine.ts";
import { gameName } from "../record/precheck.ts";
import { archiveCache, precheck } from "../record/record.ts";
import { checkMemory, runEngine } from "../record/run-engine.ts";
import { type Figures, figures } from "./figures.ts";
import { contentWithLogger, logFile, loggerFiles } from "./logger.ts";

export interface Benchmark {
  replay: string;
  engines: RecordingEngine[];
  runs: number; // of each engine
  from: number; // the heavy part's first frame
  speed: number;
  reference?: string; // another run's checksums, matched frame by frame
  content: string;
  root: string;
  out: string;
}

export interface Played {
  engine: number; // its place in Benchmark.engines
  figures: Figures;
  load: number; // the machine's load average at the run's start
}

// As the page's (REDUCED_SETTINGS, pages/player/replay/engine-fs.mjs).
const SETTINGS = { UseLuaMemPools: "0", TextureMemPoolSize: "0", VFSCacheArchiveFiles: "0" };

function requireSync(b: Benchmark, checksums: string): void {
  const ours = readChecksums(checksums);
  const expected = expectedOf(b.replay);
  const verdicts = [againstDemo(ours, expected)];
  if (b.reference)
    verdicts.push(againstReference(ours, readChecksums(b.reference), lastSharedFrame(expected)));
  const lines = verdicts.flatMap((v) => v.lines);
  if (!verdicts.every((v) => v.ok)) throw new Error(`out of sync: ${lines.join("; ")}`);
  process.stderr.write(`    in sync: ${lines.join("; ")}\n`);
}

async function playOnce(b: Benchmark, engine: number, run: number, content: string) {
  const { command, args, build } = b.engines[engine] as RecordingEngine;
  const out = join(b.out, `engine-${engine + 1}-run-${run}`);
  const load = loadavg()[0] as number;
  await runEngine({
    engine: command,
    engineArgs: args,
    replay: b.replay,
    files: loggerFiles(b.speed),
    out,
    content,
    settings: SETTINGS,
    archiveCache: archiveCache(b.root, build),
  });
  const checksums = logFile(join(out, "write-dir"), "checksums.txt");
  requireSync(b, checksums);
  return { engine, load, figures: figuresIn(dirname(checksums), b.replay, b.from) };
}

function textOf(dir: string, name: string): string {
  const gz = join(dir, `${name}.gz`);
  if (existsSync(gz)) return gunzipSync(readFileSync(gz)).toString("utf8");
  if (existsSync(join(dir, name))) return readFileSync(join(dir, name), "utf8");
  throw new ExitError(`no ${name} in ${dir}: not a run with the logger that reached its end`);
}

/** The figures of a run whose logger files (plain or gzipped) are in `dir`, from frame `from` to
 * the replay's end: also a page's run, as scripts/browser-replay.sh keeps it. */
export function figuresIn(dir: string, replay: string, from: number): Figures {
  const part = { from, to: expectedOf(replay).lastFrame };
  return figures(textOf(dir, "timing.csv"), textOf(dir, "stats.csv"), part);
}

/** Plays every run; `onRun` is called after each. */
export async function playBenchmark(
  b: Benchmark,
  onRun: (played: Played) => void,
): Promise<Played[]> {
  for (const engine of b.engines) precheck({ ...b, engine });
  await requireSoundNode();
  const content = join(b.out, "content");
  contentWithLogger(b.content, content, gameName(startScript(gunzipSync(readFileSync(b.replay)))));
  const played: Played[] = [];
  for (let run = 1; run <= b.runs; run++)
    for (const engine of b.engines.keys()) {
      checkMemory(8);
      const one = await playOnce(b, engine, run, content);
      played.push(one);
      onRun(one);
    }
  rmSync(content, { recursive: true });
  return played;
}
