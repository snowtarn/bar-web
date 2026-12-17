// What a large selection costs the simulation: the engine viewer page is opened and,
// with it playing, units are selected (a group of one kind through the page's own
// selection, or a box dragged with the mouse over everything). The simulation's frames
// per second are measured before, during and after each selection, with the files the
// page asked the engine for and those it read without the engine (the unit pictures of the
// selection's panel).
import type { Page } from "playwright-core";
import { gotoWhenReachable } from "./run-page.ts";

const SAMPLE_MS = 50;
const PAGE_UP_MS = 600_000; // an engine page downloads the game and starts the engine first
const MIN_FRAME = 600; // the engine plays for real (not the first frames)
const SETTLE_MS = 1500; // the first moments after a change are left out of its rate

export interface Phase {
  name: string;
  simPerSecond: number; // simulation frames per second over the phase
  slowestSecond: number; // the lowest rate over any one second of it
  drawnPerSecond: number; // frames drawn per second
  longestStallMs: number; // the longest time the simulation's frame stood still
  assets: string[]; // the files the page asked the engine for, each with the time it took
  pageReads: Reads; // the game's files the page read without the engine
}

export interface Reads {
  files: number;
  bytes: number;
}

export interface SelectionRun {
  kind: number; // the unit definition selected
  selected: number; // units in the selection
  phases: Phase[]; // before, during, after
}

export interface Sample {
  at: number;
  sim: number;
  drawn: number;
}

/** A selection: `size` units of the `rank`-th commonest kind on the map (0: the commonest). */
export interface Case {
  size: number; // BOX_SIZE: whatever a box dragged over the whole picture takes
  rank: number;
}

export const BOX_SIZE = -1;

export interface Plan {
  cases: Case[];
  phaseSeconds: number;
  startFrame: number; // the frame to seek to first (0: none)
}

type Ui = {
  viewer: {
    playback: { frame: number };
    selection: number[];
    framesDrawn: number;
    units: { count: number; id(i: number): number; def(id: number): number };
  };
  hud: { select(ids: number[]): void };
  transport: { seeking: unknown; seek(frame: number): Promise<void> };
};

// Samples the simulation's and the drawn frame every SAMPLE_MS for `ms`.
function sampleFor({ ms, every }: { ms: number; every: number }): Promise<Sample[]> {
  const { viewer } = (globalThis as unknown as { ui: Ui }).ui;
  const samples: Sample[] = [];
  return new Promise((resolve) => {
    const started = performance.now();
    const timer = setInterval(() => {
      const at = performance.now() - started;
      samples.push({ at, sim: viewer.playback.frame, drawn: viewer.framesDrawn });
      if (at >= ms) {
        clearInterval(timer);
        resolve(samples);
      }
    }, every);
  });
}

// Times the asset requests the page makes of the engine (until taken).
function watchAssets(): void {
  const w = globalThis as unknown as {
    __assets: string[];
    ui: { viewer: { findAsset(path: string): Promise<unknown> } };
  };
  w.__assets = [];
  const find = w.ui.viewer.findAsset.bind(w.ui.viewer);
  w.ui.viewer.findAsset = async (path: string) => {
    const at = performance.now();
    try {
      return await find(path);
    } finally {
      w.__assets.push(`${path} ${Math.round(performance.now() - at)}ms`);
    }
  };
}

function takeAssets(): string[] {
  const w = globalThis as unknown as { __assets: string[] };
  return w.__assets.splice(0);
}

// Selects the case's units (size 0: none); returns the kind and the count.
function selectGroup({ size, rank }: Case): { kind: number; selected: number } {
  const { viewer, hud } = (globalThis as unknown as { ui: Ui }).ui;
  const byKind = new Map<number, number[]>();
  for (let i = 0; i < viewer.units.count; i++) {
    const id = viewer.units.id(i);
    const kind = viewer.units.def(id);
    byKind.set(kind, [...(byKind.get(kind) ?? []), id]);
  }
  const [kind, ids] = [...byKind].sort((a, b) => b[1].length - a[1].length)[rank] ?? [-1, []];
  const chosen = ids.slice(0, size);
  hud.select(chosen);
  return { kind, selected: chosen.length };
}

function rate(samples: Sample[], key: "sim" | "drawn"): number {
  const [first, last] = [samples[0], samples[samples.length - 1]];
  if (!first || !last || last.at <= first.at) return 0;
  return ((last[key] - first[key]) * 1000) / (last.at - first.at);
}

// The lowest rate over any stretch of one second.
function slowest(samples: Sample[]): number {
  const perSecond = Math.round(1000 / SAMPLE_MS);
  let lowest = Number.POSITIVE_INFINITY;
  for (let i = perSecond; i < samples.length; i++)
    lowest = Math.min(lowest, rate(samples.slice(i - perSecond, i + 1), "sim"));
  return Number.isFinite(lowest) ? lowest : 0;
}

// The longest time the simulation's frame stood still between two samples.
function stall(samples: Sample[]): number {
  let longest = 0;
  let since = samples[0]?.at ?? 0;
  for (let i = 1; i < samples.length; i++) {
    const [now, last] = [samples[i], samples[i - 1]];
    if (!now || !last) continue;
    if (now.sim !== last.sim) since = now.at;
    longest = Math.max(longest, now.at - since);
  }
  return Math.round(longest);
}

// The page's reads without the engine so far (none where it reads everything through it).
function pageReads(): Reads {
  const reads = (globalThis as unknown as { ui: { pageReads: Reads | null } }).ui.pageReads;
  return { files: reads?.files ?? 0, bytes: reads?.bytes ?? 0 };
}

const NO_READS: Reads = { files: 0, bytes: 0 };

export function phaseOf(
  name: string,
  samples: Sample[],
  assets: string[] = [],
  reads: Reads = NO_READS,
): Phase {
  const settled = samples.filter((s) => s.at >= SETTLE_MS);
  const round = (v: number) => Math.round(v * 10) / 10;
  return {
    name,
    longestStallMs: stall(samples),
    assets,
    pageReads: reads,
    simPerSecond: round(rate(settled, "sim")),
    slowestSecond: round(slowest(settled)),
    drawnPerSecond: round(rate(settled, "drawn")),
  };
}

async function measured(page: Page, seconds: number, name: string): Promise<Phase> {
  const before = await page.evaluate(pageReads);
  const samples = await page.evaluate(sampleFor, { ms: seconds * 1000, every: SAMPLE_MS });
  const assets = await page.evaluate(takeAssets);
  const after = await page.evaluate(pageReads);
  const reads = { files: after.files - before.files, bytes: after.bytes - before.bytes };
  return phaseOf(name, samples, assets, reads);
}

function seekTo(frame: number): Promise<void> {
  return (globalThis as unknown as { ui: Ui }).ui.transport.seek(frame);
}

// Waits until no seek is under way (a link's start time is reached by one).
async function waitForSeekEnd(page: Page): Promise<void> {
  await page.waitForFunction(
    ({ frame }) => {
      const ui = (globalThis as unknown as { ui?: Ui }).ui;
      return ui && !ui.transport.seeking && ui.viewer.playback.frame >= frame;
    },
    { frame: MIN_FRAME },
    { timeout: PAGE_UP_MS, polling: 1000 },
  );
}

function selectionSize(): number {
  return (globalThis as unknown as { ui: Ui }).ui.viewer.selection.length;
}

// A box dragged over the picture with the mouse, as a visitor selects many units.
async function boxSelect(page: Page): Promise<{ kind: number; selected: number }> {
  const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(width * 0.2, height * 0.25);
  await page.mouse.down();
  await page.mouse.move(width / 2, height / 2, { steps: 5 });
  await page.mouse.move(width * 0.8, height * 0.7, { steps: 5 });
  await page.mouse.up();
  return { kind: -1, selected: await page.evaluate(selectionSize) };
}

function select(page: Page, one: Case) {
  if (one.size === BOX_SIZE) return boxSelect(page);
  return page.evaluate(selectGroup, one);
}

async function oneCase(page: Page, one: Case, seconds: number): Promise<SelectionRun> {
  const before = await measured(page, seconds, "before");
  const group = await select(page, one);
  const during = await measured(page, seconds, "during");
  await page.evaluate(selectGroup, { size: 0, rank: 0 });
  const after = await measured(page, seconds, "after");
  return { ...group, phases: [before, during, after] };
}

// Opens `url`, waits until the page plays, then measures each selection size in turn.
export async function measureSelections(
  page: Page,
  url: string,
  plan: Plan,
): Promise<SelectionRun[]> {
  await gotoWhenReachable(page, url, 60_000);
  await page.waitForFunction(
    () => ((globalThis as { ui?: Ui }).ui?.viewer.playback.frame ?? 0) > 0,
    null,
    { timeout: PAGE_UP_MS },
  );
  if (plan.startFrame > 0) await page.evaluate(seekTo, plan.startFrame);
  await waitForSeekEnd(page);
  await page.evaluate(watchAssets);
  const runs: SelectionRun[] = [];
  for (const one of plan.cases) runs.push(await oneCase(page, one, plan.phaseSeconds));
  return runs;
}

// What is wrong with the runs: a selection that lowered the simulation's rate by more than `limit`.
export function selectionProblems(runs: SelectionRun[], limit = 0.2): string[] {
  return runs.flatMap((run) => {
    const [before, during] = run.phases;
    if (!before || !during || before.simPerSecond <= 0) return [];
    const drop = 1 - during.simPerSecond / before.simPerSecond;
    return drop > limit
      ? [
          `selecting ${run.selected} units lowered the simulation from ${before.simPerSecond} to ${during.simPerSecond} frames/s`,
        ]
      : [];
  });
}
