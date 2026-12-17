// Wall-clock and video minutes watched, by group, from an export of the usage statistics'
// batches (the same CSV as timeline.ts). The export has no country or address: the groups
// are columns of the batch (os, browser, input, renderer, profile, connection, day, page).
//   node tools/usage/src/watched.ts export.csv [--by os|browser|input|renderer|profile|connection|day|page]
// A `watch` event counts once however often its batch was sent (the same session, time and
// seconds). Events without `video` (older pages) add to the wall-clock minutes only, and the
// minutes of the events that have it are shown beside, so the ratio compares like with like.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parseCsv } from "./timeline.ts";

export const GROUPS = [
  "os",
  "browser",
  "input",
  "renderer",
  "profile",
  "connection",
  "day",
  "page",
];

export interface Total {
  events: number;
  wallSeconds: number;
  videoSeconds: number; // of the events that have `video`
  wallWithVideo: number; // wall-clock seconds of those same events
}

interface Watch {
  t: number;
  e: string;
  seconds?: number;
  video?: number;
}

const empty = (): Total => ({ events: 0, wallSeconds: 0, videoSeconds: 0, wallWithVideo: 0 });

function add(total: Total, { seconds = 0, video }: Watch): void {
  total.events++;
  total.wallSeconds += seconds;
  if (typeof video !== "number") return;
  total.videoSeconds += video;
  total.wallWithVideo += seconds;
}

// The totals by the value of column `by`, each `watch` event once.
export function watchedBy(rows: string[][], by: string): Map<string, Total> {
  const [header, ...batches] = rows;
  const column = (row: string[], name: string) => row[header.indexOf(name)] ?? "";
  const seen = new Set<string>();
  const totals = new Map<string, Total>();
  for (const row of batches.filter((r) => r.length === header.length)) {
    const session = column(row, "session");
    const records = JSON.parse(column(row, "records")) as Watch[];
    for (const event of records.filter((r) => r.e === "watch")) {
      const key = `${session} ${event.t} ${event.seconds}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const group = column(row, by) || "unknown";
      totals.set(group, totals.get(group) ?? empty());
      add(totals.get(group) as Total, event);
    }
  }
  return totals;
}

const minutes = (seconds: number) => (seconds / 60).toFixed(1);

// One line per group, the biggest first: wall-clock minutes, video minutes, and their ratio.
export function table(totals: Map<string, Total>): string[] {
  const lines = ["group             events  wall min  video min  video/wall"];
  const sorted = [...totals].sort((a, b) => b[1].wallSeconds - a[1].wallSeconds);
  for (const [group, t] of sorted) {
    const ratio = t.wallWithVideo > 0 ? (t.videoSeconds / t.wallWithVideo).toFixed(2) : "-";
    const video = t.wallWithVideo > 0 ? minutes(t.videoSeconds) : "-";
    lines.push(
      `${group.padEnd(16)} ${String(t.events).padStart(7)} ${minutes(t.wallSeconds).padStart(9)} ${video.padStart(10)} ${ratio.padStart(11)}`,
    );
  }
  return lines;
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { by: { type: "string", default: "os" } },
  });
  const [file] = positionals;
  if (!file || !GROUPS.includes(values.by)) {
    console.error(`usage: node tools/usage/src/watched.ts EXPORT.csv [--by ${GROUPS.join("|")}]`);
    process.exit(2);
  }
  for (const line of table(watchedBy(parseCsv(readFileSync(file, "utf8")), values.by)))
    console.log(line);
}

if (import.meta.main) main();
