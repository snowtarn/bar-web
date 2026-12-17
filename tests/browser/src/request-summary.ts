// How many requests a page made, and to which origins: the report's "requests", for load
// measurements over a real network.
import type { SeenRequest } from "./beacon-check.ts";

interface RequestSummary {
  total: number;
  byOrigin: Record<string, number>;
  /** requests for each engine package (an address under /engine/<id>/, or the site's copy of its
   * script under /engine/<id>-<policy hash>/) */
  byEngine: Record<string, number>;
}

const ENGINE_PACKAGE = /\/engine\/([^/]+?)(?:-[A-Z2-7]{8})?\//;

export function summarizeRequests(seen: SeenRequest[]): RequestSummary {
  const byOrigin: Record<string, number> = {};
  const byEngine: Record<string, number> = {};
  for (const { url } of seen) {
    const origin = new URL(url).origin;
    byOrigin[origin] = (byOrigin[origin] ?? 0) + 1;
    const engine = ENGINE_PACKAGE.exec(new URL(url).pathname)?.[1];
    if (engine) byEngine[engine] = (byEngine[engine] ?? 0) + 1;
  }
  return { total: seen.length, byOrigin, byEngine };
}
