// What a large selection costs the simulation: the engine viewer page is opened and,
// with it playing, units are selected (a group of one kind through the page's own
// selection, or a box dragged with the mouse around every unit on screen, which must then
// all be selected). The simulation's frames per second are measured before, during and after each selection, with the files the
// page asked the engine for and those it read without the engine (the unit pictures of the
// selection's panel). A rate lower than allowed is measured again in the same game: a selection
// that costs too much does so every time, a machine that was busy for a moment does not.
import type { Page } from "playwright-core";
import { whilePageMoves } from "./page-watch.ts";
import { gotoWhenReachable } from "./run-page.ts";

const SAMPLE_MS = 50;
const START_MS = 1_200_000; // the most an engine page may take to start and reach the frame
const MEASURE_MS = 600_000; // the most the measured cases may take
const MIN_FRAME = 600; // the engine plays for real (not the first frames)
const SETTLE_MS = 1500; // the first moments after a change are left out of its rate
// CSS pixels around the units a box must take: more than one moves while the mouse drags.
const BOX_MARGIN = 30;
const GAME_SPEED = 30; // simulation frames a second; a game that was behind runs faster to catch up
const MAX_DROP = 0.2; // of the rate, while units are selected
const MAX_TRIES = 3;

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
  box?: BoxResult; // for a box: what it had to take
  phases: Phase[]; // before, during, after
  tries?: number; // how often it was measured
}

export interface BoxResult {
  expected: number; // units on screen the box was drawn around
  missed: Spot[]; // those still in it afterwards that it did not select, and where they are
}

export interface Spot {
  id: number;
  x: number; // where the unit is drawn, CSS pixels
  y: number;
}

export type Point = [number, number];
export type Drag = [from: Point, to: Point];

export interface Sample {
  at: number;
  sim: number;
  drawn: number;
}

/** A selection: `size` units of the `rank`-th commonest kind on the map (0: the commonest). */
export interface Case {
  size: number; // BOX_SIZE: whatever a box dragged around every unit on screen takes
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
    pixelRatio: number;
    units: {
      count: number;
      id(i: number): number;
      def(id: number): number;
      position(id: number): [number, number, number];
    };
    screenPoint(x: number, y: number, z: number): { x: number; y: number } | null;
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
    { timeout: 0, polling: 1000 },
  );
}

// The units drawn on the canvas, at least `margin` inside its edges. Asked of each unit's
// position, not of the box selection that is being checked.
function unitSpots(margin: number): Spot[] {
  const { viewer } = (globalThis as unknown as { ui: Ui }).ui;
  const canvas = (
    document.querySelector("canvas.battle-canvas") as HTMLCanvasElement
  ).getBoundingClientRect();
  const spots: Spot[] = [];
  for (let i = 0; i < viewer.units.count; i++) {
    const id = viewer.units.id(i);
    const at = viewer.screenPoint(...viewer.units.position(id));
    if (!at) continue;
    const [x, y] = [at.x / viewer.pixelRatio, at.y / viewer.pixelRatio];
    const inside =
      x >= margin && y >= margin && x <= canvas.width - margin && y <= canvas.height - margin;
    if (inside) spots.push({ id, x: canvas.left + x, y: canvas.top + y });
  }
  return spots;
}

/** The box `margin` around the spots, as the drags that draw it: one from each corner. */
export function dragsAround(spots: Spot[], margin: number): Drag[] {
  const xs = spots.map((s) => s.x);
  const ys = spots.map((s) => s.y);
  const [left, right] = [Math.min(...xs) - margin, Math.max(...xs) + margin];
  const [top, bottom] = [Math.min(...ys) - margin, Math.max(...ys) + margin];
  return [
    [
      [left, top],
      [right, bottom],
    ],
    [
      [right, bottom],
      [left, top],
    ],
    [
      [right, top],
      [left, bottom],
    ],
    [
      [left, bottom],
      [right, top],
    ],
  ];
}

// The first drag that starts on the picture itself: a panel over it would take the press.
function onPicture(drags: Drag[]): Drag | null {
  const starts = ([[x, y]]: Drag) =>
    document.elementFromPoint(x, y)?.matches("canvas.battle-canvas");
  return drags.find(starts) ?? null;
}

async function drag(page: Page, [from, to]: Drag): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 10 });
  await page.mouse.up();
}

const selectedIds = (): number[] => [...(globalThis as unknown as { ui: Ui }).ui.viewer.selection];

/** Of the units `wanted`, those at `now` still in the box that are not `selected`. One that drove out of it is not missed. */
export function missedIn([from, to]: Drag, wanted: Spot[], now: Spot[], selected: number[]) {
  const ids = new Set(wanted.map((s) => s.id));
  const between = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b);
  const inBox = (s: Spot) => between(s.x, from[0], to[0]) && between(s.y, from[1], to[1]);
  return now.filter((s) => ids.has(s.id) && inBox(s) && !selected.includes(s.id));
}

// A box dragged with the mouse around the units on screen, as a visitor selects many.
async function boxSelect(page: Page) {
  const spots = await page.evaluate(unitSpots, BOX_MARGIN);
  if (spots.length === 0) return { kind: -1, selected: 0, box: { expected: 0, missed: [] } };
  const chosen = await page.evaluate(onPicture, dragsAround(spots, BOX_MARGIN));
  if (!chosen) throw new Error("no corner of the box around the units is on the picture");
  await drag(page, chosen);
  const now = await page.evaluate(unitSpots, 0);
  const selected = await page.evaluate(selectedIds);
  const missed = missedIn(chosen, spots, now, selected);
  return { kind: -1, selected: selected.length, box: { expected: spots.length, missed } };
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

/** Measures until the rate held, at most MAX_TRIES times. A box that left units out is not tried again. */
export async function measuredAgain(measure: () => Promise<SelectionRun>): Promise<SelectionRun> {
  for (let tries = 1; ; tries++) {
    const run = { ...(await measure()), tries };
    const settled = boxProblems(run).length > 0 || rateProblems(run).length === 0;
    if (settled || tries === MAX_TRIES) return run;
  }
}

// Waits until the page plays, at the plan's frame.
async function playing(page: Page, plan: Plan): Promise<void> {
  await page.waitForFunction(
    () => ((globalThis as { ui?: Ui }).ui?.viewer.playback.frame ?? 0) > 0,
    null,
    { timeout: 0 },
  );
  if (plan.startFrame > 0) await page.evaluate(seekTo, plan.startFrame);
  await waitForSeekEnd(page);
}

async function measuredCases(page: Page, plan: Plan): Promise<SelectionRun[]> {
  await page.evaluate(watchAssets);
  const runs: SelectionRun[] = [];
  for (const one of plan.cases)
    runs.push(await measuredAgain(() => oneCase(page, one, plan.phaseSeconds)));
  return runs;
}

// Opens `url`, waits until the page plays, then measures each selection size in turn.
export async function measureSelections(
  page: Page,
  url: string,
  plan: Plan,
): Promise<SelectionRun[]> {
  await gotoWhenReachable(page, url, 60_000);
  await whilePageMoves(page, playing(page, plan), START_MS, { servers: [url] });
  return whilePageMoves(page, measuredCases(page, plan), MEASURE_MS, { servers: [url] });
}

function rateProblems({ selected, phases: [before, during] }: SelectionRun): string[] {
  if (!before || !during || before.simPerSecond <= 0) return [];
  const drop = 1 - during.simPerSecond / Math.min(before.simPerSecond, GAME_SPEED);
  return drop > MAX_DROP
    ? [
        `selecting ${selected} units lowered the simulation from ${before.simPerSecond} to ${during.simPerSecond} frames/s`,
      ]
    : [];
}

function boxProblems({ box }: SelectionRun): string[] {
  if (!box) return [];
  if (box.expected === 0) return ["no unit on screen to drag a box around"];
  if (box.missed.length === 0) return [];
  const missed = box.missed.map((s) => `${s.id} at ${Math.round(s.x)}, ${Math.round(s.y)}`);
  return [
    `a box around ${box.expected} units did not select ${missed.length} of them (${missed.join("; ")})`,
  ];
}

// What is wrong with the runs: a box that left units out, or a selection that lowered the
// simulation's rate by more than MAX_DROP.
export function selectionProblems(runs: SelectionRun[]): string[] {
  return runs.flatMap((run) => [...boxProblems(run), ...rateProblems(run)]);
}
