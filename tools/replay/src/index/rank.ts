// "Best" replays: the measures of a replay's statistics (stats.json, ../stats: the engine's own
// team statistics and game events), its interest from 0 to 1, and the landing page's "best"
// score, which also weighs how recent it is (the page orders by it: orders.mjs bestKey).

import { HALF_LIFE_DAYS } from "../../../../pages/landing/orders.mjs";

export interface RankStats {
  frames: { perSecond: number };
  binFrames: number;
  teams: readonly { allyTeam: number }[];
  unitsAlive: readonly number[][];
  damageTaken: readonly number[][];
  events: readonly { kind: string }[];
}

export interface Measures {
  dpm: number;
  peak: number;
  closeness: number;
  leadChanges: number;
  nukes: number;
  tier3: number;
  commanders: number;
}

const PEAK_WINDOW_S = 30;
const MIDDLE = 0.8; // closeness is measured over the middle of the game
const LEAD_MARGIN = 0.1; // a lead changes only past this share
const SHORT_GAME_S = 300;
export const ACTIVITY_PARTS = 24;
const ACTIVITY_LEVELS = 9;

// First guesses from two recordings (1v1 and 8v8); named so that
// they can be tuned on a real batch.
export const REFERENCE = { dpmPerPlayer: 20_000, peak: 1_000_000 };
export const WEIGHTS = { dpm: 0.35, peak: 0.2, closeness: 0.2, leads: 0.1, spectacle: 0.15 };
const MAX_LEADS = 4;
const MAX_SPECTACLE = 6;

const DAY_MS = 86_400_000;

const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0);

// Damage taken by all ally teams, per bin.
function damagePerBin(stats: RankStats): number[] {
  const bins = Math.max(0, ...stats.damageTaken.map((s) => s.length));
  const total: number[] = new Array(bins).fill(0);
  for (const series of stats.damageTaken)
    series.forEach((v, i) => {
      total[i] += v ?? 0;
    });
  return total;
}

// Units alive per ally team, per bin.
function unitsPerAllyTeam(stats: RankStats): number[][] {
  const allies = new Map<number, number[]>();
  stats.teams.forEach((team, i) => {
    const series = stats.unitsAlive[i] ?? [];
    const into = allies.get(team.allyTeam) ?? [];
    series.forEach((v, b) => {
      into[b] = (into[b] ?? 0) + (v ?? 0);
    });
    allies.set(team.allyTeam, into);
  });
  return [...allies.values()];
}

// The most of `values` in any `width` consecutive bins.
export function windowMax(values: readonly number[], width: number): number {
  let best = 0;
  let running = 0;
  values.forEach((v, i) => {
    running += v - (i >= width ? values[i - width] : 0);
    best = Math.max(best, running);
  });
  return best;
}

// The two ally teams with the most units at their peak.
function twoLargest(allies: readonly number[][]): number[][] {
  return [...allies].sort((a, b) => Math.max(0, ...b) - Math.max(0, ...a)).slice(0, 2);
}

function middleBins(length: number): [number, number] {
  const cut = Math.floor((length * (1 - MIDDLE)) / 2);
  return [cut, Math.max(cut + 1, length - cut)];
}

// 1 when the two largest ally teams have as many units all through the middle
// of the game, towards 0 when one has all of them.
export function closenessOf(allies: readonly number[][]): number {
  const [a = [], b = []] = twoLargest(allies);
  const [from, to] = middleBins(Math.max(a.length, b.length));
  const gaps: number[] = [];
  for (let i = from; i < to; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x + y > 0) gaps.push(Math.abs(x - y) / (x + y));
  }
  return gaps.length === 0 ? 0 : 1 - sum(gaps) / gaps.length;
}

// How often the larger of the two largest ally teams changes, by more than the margin.
export function leadChangesOf(allies: readonly number[][]): number {
  const [a = [], b = []] = twoLargest(allies);
  let leader = 0;
  let changes = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    const lead = x + y === 0 ? 0 : (x - y) / (x + y);
    const now = lead > LEAD_MARGIN ? 1 : lead < -LEAD_MARGIN ? -1 : leader;
    if (leader !== 0 && now !== leader) changes++;
    leader = now;
  }
  return changes;
}

const countOf = (events: RankStats["events"], kind: string) =>
  events.filter((e) => e.kind === kind).length;

export function measuresOf(stats: RankStats): Measures {
  const damage = damagePerBin(stats);
  const minutes = (damage.length * stats.binFrames) / stats.frames.perSecond / 60;
  const allies = unitsPerAllyTeam(stats);
  const binsPerWindow = Math.max(
    1,
    Math.round((PEAK_WINDOW_S * stats.frames.perSecond) / stats.binFrames),
  );
  return {
    dpm: Math.round(minutes > 0 ? sum(damage) / minutes : 0),
    peak: Math.round(windowMax(damage, binsPerWindow)),
    closeness: Number(closenessOf(allies).toFixed(3)),
    leadChanges: leadChangesOf(allies),
    nukes: countOf(stats.events, "nuke"),
    tier3: countOf(stats.events, "tier3"),
    commanders: countOf(stats.events, "commander-died"),
  };
}

// 0 to 1, on a log scale, reaching 1 at `reference`.
export function scaled(value: number, reference: number): number {
  return Math.min(1, Math.log1p(Math.max(0, value)) / Math.log1p(reference));
}

// How worth watching a replay is, from 0 to 1, whatever its age.
export function interestOf(
  measures: Measures,
  { durationS, players }: { durationS: number; players: number },
): number {
  const parts =
    WEIGHTS.dpm * scaled(measures.dpm / Math.max(1, players), REFERENCE.dpmPerPlayer) +
    WEIGHTS.peak * scaled(measures.peak, REFERENCE.peak) +
    WEIGHTS.closeness * measures.closeness +
    WEIGHTS.leads * (Math.min(measures.leadChanges, MAX_LEADS) / MAX_LEADS) +
    WEIGHTS.spectacle *
      (Math.min(measures.nukes + 2 * measures.tier3, MAX_SPECTACLE) / MAX_SPECTACLE);
  return Number((parts * Math.min(1, durationS / SHORT_GAME_S)).toFixed(3));
}

// The landing page's "best": interest, halved every HALF_LIFE_DAYS of age.
export function bestScore(
  entry: { date: string | null; interest?: number },
  nowMs: number,
): number {
  const ageDays = Math.max(0, (nowMs - Date.parse(entry.date ?? "")) / DAY_MS);
  return (entry.interest ?? 0) * 0.5 ** (ageDays / HALF_LIFE_DAYS);
}

// Damage per second over the game in ACTIVITY_PARTS equal parts, as levels
// 0 to ACTIVITY_LEVELS on a log scale against the busiest part.
export function activityOf(stats: RankStats): number[] {
  const damage = damagePerBin(stats);
  const parts: number[] = new Array(ACTIVITY_PARTS).fill(0);
  damage.forEach((v, i) => {
    parts[Math.min(ACTIVITY_PARTS - 1, Math.floor((i * ACTIVITY_PARTS) / damage.length))] += v;
  });
  const top = Math.max(...parts);
  return parts.map((v) => (top > 0 ? Math.round(ACTIVITY_LEVELS * scaled(v, top)) : 0));
}
