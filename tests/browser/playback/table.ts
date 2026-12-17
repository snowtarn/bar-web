// The playback measurements as rows and a Markdown table.
import {
  type Bytes,
  bufferedOverTime,
  bytesFetched,
  CAUSES,
  type Cause,
  type RunData,
  silentStalls,
  stallCauses,
} from "./analyse.ts";

export interface Row {
  recording: string;
  stretch: string;
  profile: string;
  speed: number;
  firstPictureMs: number;
  stalls: number;
  stallSeconds: number;
  longestSeconds: number;
  minGapSeconds: number | null; // the shortest time between two stalls (null: fewer than two)
  causes: Record<Cause, number>; // ms
  bufferedMin: number; // game seconds held ahead, after the first 10 s of play
  bufferedMedian: number;
  bytes: Bytes;
  buffered: [number, number][];
  silent: number; // stalls the page did not say (the playback buffer's status did not show them)
  error?: string;
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] as number) : 0;
};

function minGap(stalls: RunData["stalls"]): number | null {
  if (stalls.length < 2) return null;
  let gap = Number.POSITIVE_INFINITY;
  for (let i = 1; i < stalls.length; i++)
    gap = Math.min(gap, (stalls[i]?.start ?? 0) - (stalls[i - 1]?.end ?? 0));
  return gap / 1000;
}

interface RowMeta {
  recording: string;
  stretch: string;
  profile: string;
  speed: number;
  firstPictureMs: number;
  endFrame: number;
}

export function rowOf(run: RunData, meta: RowMeta): Row {
  const buffered = bufferedOverTime(run);
  const settled = buffered.filter(([t]) => t >= 10).map(([, ahead]) => ahead);
  const lengths = run.stalls.map((s) => s.end - s.start);
  return {
    ...meta,
    stalls: run.stalls.length,
    silent: silentStalls(run).length,
    stallSeconds: lengths.reduce((n, v) => n + v, 0) / 1000,
    longestSeconds: Math.max(0, ...lengths) / 1000,
    minGapSeconds: minGap(run.stalls),
    causes: stallCauses(run.stalls, run.waits),
    bufferedMin: settled.length ? Math.min(...settled) : 0,
    bufferedMedian: median(settled),
    bytes: bytesFetched(run, meta.endFrame),
    buffered,
  };
}

const s1 = (v: number) => v.toFixed(1);
const mb = (bytes: number) => (bytes / 1e6).toFixed(2);

// "chunk 80 %, view 15 %": the causes that took at least 5 % of the stall time.
function causeText(causes: Record<Cause, number>): string {
  const total = CAUSES.reduce((n, c) => n + causes[c], 0);
  if (total === 0) return "-";
  return CAUSES.filter((c) => causes[c] / total >= 0.05)
    .sort((a, b) => causes[b] - causes[a])
    .map((c) => `${c} ${Math.round((causes[c] / total) * 100)} %`)
    .join(", ");
}

export function playbackTable(rows: readonly Row[]): string {
  const head = [
    "| Recording | Stretch | Link | Speed | First picture | Stalls (silent) | Stalled s | Longest s | Min gap s | Where the stall time went | Held ahead s (min / median) | Chunks MB | Tracks MB | Other MB | Duplicate MB | Ahead at end MB |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const lines = rows.map((r) =>
    r.error
      ? `| ${r.recording} | ${r.stretch} | ${r.profile} | ${r.speed} | error: ${r.error.split("\n")[0]} |`
      : `| ${r.recording} | ${r.stretch} | ${r.profile} | ${r.speed} | ${s1(r.firstPictureMs / 1000)} s | ${r.stalls} (${r.silent}) | ${s1(r.stallSeconds)} | ${s1(r.longestSeconds)} | ${r.minGapSeconds === null ? "-" : s1(r.minGapSeconds)} | ${causeText(r.causes)} | ${s1(r.bufferedMin)} / ${s1(r.bufferedMedian)} | ${mb(r.bytes.chunks)} | ${mb(r.bytes.tracks)} | ${mb(r.bytes.other)} | ${mb(r.bytes.duplicate)} | ${mb(r.bytes.aheadAtEnd)} |`,
  );
  return [...head, ...lines].join("\n");
}
