// Types of live-stats.mjs, for TypeScript code that reuses it (tools/replay/src/stats).
export const STATS_FORMAT: string;
export const STATS_VERSION: number;
export const SERIES: readonly string[];

export interface Marker {
  frame: number;
  kind: string;
  allyTeam: number;
  team?: number;
  unitId?: number; // the unit an event is about
}

export interface GameEventLike {
  frame: number;
  kind: number;
  team: number;
  allyTeam: number;
  unitId?: number;
}

export function markerEvent(e: GameEventLike): Marker | null;

export interface TeamLike {
  id: number;
  allyTeam: number;
  name: string;
  present: boolean;
  gaia: boolean;
}

export interface StatsSource {
  teams(): readonly TeamLike[] | null;
  teamStates(): { frame: number; teams: { team: number; unitCount: number }[] } | null;
  teamStatistics(): { frame: number; teams: { team: number; damageReceived: number }[] } | null;
  gameEvents(from: number): { count: number; lost: number; events: GameEventLike[] } | null;
}

export interface Stats {
  format: string;
  version: number;
  frames: { first: number; last: number; perSecond: number };
  binFrames: number;
  teams: { team: number; allyTeam: number; name: string }[];
  unitsAlive: number[][];
  damageTaken: number[][];
  series: Record<string, number[][]>; // SERIES per ally team and bin
  events: Marker[];
  chat: unknown[];
}

export class LiveStats {
  constructor(options: {
    lastFrame: () => number; // the game's end as far as known, read for each result
    firstFrame?: number;
    perSecond?: number;
    binFrames?: number;
  });
  version: number;
  setChat(lines: unknown[]): void;
  result(): Stats;
}

export function liveFeeder(source: StatsSource, live: LiveStats): () => void;
