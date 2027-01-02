// Running the publish steps. Each step is a command of this tool in a child process, timed
// (wall seconds, peak KiB, user and system CPU seconds: <step>.time), its output in
// <step>.log; <step>.ended is written when it ends and <step>.done when it succeeded, so that a
// run cut off starts again at the steps it was in. The steps a run ran, and their times, are
// what it reports (stepTimes).
//
// The record step (the engine and its zstd) runs at nice 15, every other step at nice 19: the
// readers following the raw file must not take cores from the simulation, which is the whole
// critical path. Not SCHED_IDLE: it was no faster on a quiet machine, and on a full one the steps
// under it hardly ran.
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errorLine, tailWithoutStack } from "../common/error-line.ts";
import { DESYNC_CODE, ExitError, UNFIT_CODE } from "../common/exit-error.ts";

export const RECORD_NICE = 15;
export const OTHER_NICE = 19;
const CLI = join(import.meta.dirname, "..", "cli.ts");

// The encode step's allocator settings (glibc malloc; the other steps keep the defaults). Its
// threads allocate and free buffers of megabytes all game long; with glibc's defaults (an arena
// per thread, a mapping threshold that grows) the process reaches 2 GB with nothing live. Two
// arenas, and buffers from 128 KiB up mapped and given back at once, keep it near 0.5 GB.
export const ENCODE_ENV = { MALLOC_ARENA_MAX: "2", MALLOC_MMAP_THRESHOLD_: "131072" };

/** The environment a step's command runs in: this one, and the encode's allocator settings. */
export const stepEnv = (step: string, env = process.env) =>
  step === "encode" ? { ...env, ...ENCODE_ENV } : env;

export interface StepRun {
  work: string; // the run's work folder: the markers, times and logs
  log: (line: string) => void;
  ran: string[]; // the steps this run started, in order (not those done earlier)
}

export const marker = (r: StepRun, step: string, kind: "done" | "ended" | "time" | "log") =>
  join(r.work, `${step}.${kind}`);

export const stepDone = (r: StepRun, step: string) => existsSync(marker(r, step, "done"));

/** The words that start a step's command: its priority, its timing, this tool. */
export function launcher(r: StepRun, step: string): string[] {
  const priority = ["nice", "-n", String(step === "record" ? RECORD_NICE : OTHER_NICE)];
  const timing = ["/usr/bin/time", "-f", "%e %M %U %S", "-o", marker(r, step, "time")];
  return [...priority, ...timing, process.execPath, CLI];
}

function finished(child: ReturnType<typeof spawn>): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

const STDERR_LINES = 20;
const KEPT_CODES = [DESYNC_CODE, UNFIT_CODE];

/** Prints the end of a failed step's log (no stack frames) and fails with its error line; a
 * replay that does not play back as it was played keeps its exit code, as an unfit package does. */
export function stepFailed(r: StepRun, step: string, code = 1): Error {
  const log = marker(r, step, "log");
  const text = readFileSync(log, "utf8");
  process.stderr.write(`${tailWithoutStack(text, STDERR_LINES)}\n`);
  const message = `${step} failed: ${errorLine(text) || `no output, exit code ${code}`} (log: ${log})`;
  return KEPT_CODES.includes(code) ? new ExitError(message, code) : new Error(message);
}

/** Runs `replay <args>` as step `step`, unless it is done; fails naming its log. */
export async function runStep(r: StepRun, step: string, args: string[]): Promise<void> {
  if (stepDone(r, step)) {
    r.log(`${step}: done earlier, skipped`);
    return;
  }
  r.log(step);
  r.ran.push(step);
  rmSync(marker(r, step, "time"), { force: true });
  rmSync(marker(r, step, "ended"), { force: true });
  const [command, ...words] = [...launcher(r, step), ...args];
  const out = openSync(marker(r, step, "log"), "w");
  const child = spawn(command as string, words, {
    stdio: ["ignore", out, out],
    env: stepEnv(step),
  });
  const code = await finished(child).finally(() => closeSync(out));
  writeFileSync(marker(r, step, "ended"), "");
  if (code !== 0) throw stepFailed(r, step, code);
  writeFileSync(marker(r, step, "done"), "");
}

/** A step's name, and what runs it. */
export type Step = [string, () => Promise<void>];

/** Runs the steps one after the other, up to the first that fails. */
export async function runInTurn(steps: Step[]) {
  for (const [, run] of steps) await run();
}

/** Runs the steps at the same time; fails once all ended if one failed, naming each. */
export async function runTogether(r: StepRun, steps: Step[]) {
  const ended = await Promise.allSettled(steps.map(([, run]) => run()));
  const failed = steps.filter((_, i) => ended[i]?.status === "rejected");
  if (failed.length > 0)
    throw new Error(
      `failed: ${failed.map(([s]) => `${s} (log: ${marker(r, s, "log")})`).join(" ")}`,
    );
}

export interface StepTime {
  seconds: number; // wall time
  peakBytes: number; // the largest resident set of its processes
  cpuSeconds: number; // user and system
}

/** A step's time (its <step>.time, whose last line is the format's; time(1) puts a line on
 * a failed command's exit before it); null when it has none. */
export function stepTime(r: StepRun, step: string): StepTime | null {
  const file = marker(r, step, "time");
  if (!existsSync(file)) return null;
  const last = readFileSync(file, "utf8").trim().split("\n").at(-1) ?? "";
  const [seconds, kib, user, system] = last.split(/\s+/).map(Number);
  if ([seconds, kib, user, system].some((n) => n === undefined || Number.isNaN(n))) return null;
  return {
    seconds: seconds as number,
    peakBytes: (kib as number) * 1024,
    cpuSeconds: Math.round(((user as number) + (system as number)) * 100) / 100,
  };
}

/** The times of the steps this run ran, by step (one that failed too, when it was timed). */
export function stepTimes(r: StepRun): Record<string, StepTime> {
  const timed: [string, StepTime][] = [];
  for (const step of r.ran) {
    const time = stepTime(r, step);
    if (time) timed.push([step, time]);
  }
  return Object.fromEntries(timed);
}
