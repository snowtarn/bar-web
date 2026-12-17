// What the index shows of a replay, from its recording's manifest and its
// statistics (tools/replay/src/stats): small, and the same for the same inputs.
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import type { StatsTeam } from "../index/entry.ts";
import { isoDate } from "./demo-header.ts";

export interface Stats {
  teams: StatsTeam[];
  unitsAlive: number[][];
  damageTaken: number[][];
  events: { kind: string }[];
  chat?: unknown[];
}

export interface ReplaySummary {
  map: string;
  date: string;
  durationSeconds: number;
  teams: StatsTeam[];
  allyTeams: number;
  gameSize: string;
  peakUnits: number;
  damageTaken: number;
  events: Record<string, number>;
  chatLines: number;
}

/** Players per ally team, largest first, as "8v8" (an even game) or "3v2v1". */
export function gameSize(teams: StatsTeam[]): string {
  const perAlly = new Map<number, number>();
  for (const t of teams) perAlly.set(t.allyTeam, (perAlly.get(t.allyTeam) ?? 0) + 1);
  return [...perAlly.values()].sort((a, b) => b - a).join("v");
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** The most units alive at once, all teams together, over the statistics' bins. */
export function peakUnits(unitsAlive: number[][]): number {
  const bins = Math.max(0, ...unitsAlive.map((u) => u.length));
  let peak = 0;
  for (let b = 0; b < bins; b++) peak = Math.max(peak, sum(unitsAlive.map((u) => u[b] ?? 0)));
  return peak;
}

export function countKinds(events: { kind: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of events) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function summarise(manifest: Manifest, stats: Stats, unixTime: number): ReplaySummary {
  const allyTeams = new Set(stats.teams.map((t) => t.allyTeam)).size;
  return {
    map: manifest.replay.map,
    date: isoDate(unixTime),
    durationSeconds: Math.round(manifest.frames.count / manifest.frames.perSecond),
    teams: stats.teams,
    allyTeams,
    gameSize: gameSize(stats.teams),
    peakUnits: peakUnits(stats.unitsAlive),
    damageTaken: Math.round(sum(stats.damageTaken.map(sum))),
    events: countKinds(stats.events),
    chatLines: stats.chat?.length ?? 0,
  };
}
