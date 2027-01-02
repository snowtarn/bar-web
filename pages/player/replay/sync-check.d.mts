// Types of sync-check.mjs, for TypeScript code that reuses it (tools/replay).

export interface DemoComparison {
  total: number;
  matched: number;
  missing: number[];
  mismatched: number[];
  outvoted: [frame: number, player: number][];
}

export function reproduces(comparison: DemoComparison): boolean;

export function parseChecksums(text: string): Map<number, number>;
export function compareWithDemo(
  ours: Map<number, number>,
  demo: [frame: number, player: number, checksum: number][],
): DemoComparison;
export function firstDifference(
  a: Map<number, number>,
  b: Map<number, number>,
  until: number,
): number | null;
export function gameEndIn(log: string): number;
export function dueReports(
  demo: [frame: number, player: number, checksum: number][],
  ours: Map<number, number>,
  end: number,
): [frame: number, player: number, checksum: number][];
