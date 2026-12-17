// One playback run, read: its stalls and where their time went, the
// seconds of game time held ahead over time, and the bytes fetched and wasted.
// Pure: the page's report (pages/player/watch/playback-check.mjs) and the worker's and
// page's resource timing in, numbers out. Times are ms since the epoch.
import { chunkBytes, type Manifest } from "./stretches.ts";

interface Stall {
  start: number;
  end: number;
  frame: number;
}

export interface Wait {
  kind: "header" | "chunk" | "view" | "details" | "sound" | "decode";
  file: string;
  start: number;
  end: number;
}

export interface Resource {
  name: string; // the URL
  start: number;
  end: number;
  transferSize: number; // 0: from the browser's cache
}

export interface Sample {
  t: number;
  frame: number;
  buffer?: { state: string; holding: boolean }; // the playback buffer's status, where there is one
}

export interface RunData {
  manifest: Manifest;
  playFrom: number;
  stalls: Stall[];
  samples: Sample[];
  waits: Wait[];
  resources: Resource[]; // the worker's and the page's
}

// Where a stall's time went, by what the decoder was doing (in this order of
// precedence): waiting for a chunk's bytes, a track's, the header's; decoding;
// or nothing (idle: the page had not asked, or a message was on its way).
export const CAUSES = ["chunk", "view", "sound", "details", "header", "decode", "idle"] as const;
export type Cause = (typeof CAUSES)[number];

const covers = (w: Wait, t: number) => w.start <= t && t < w.end;

function causeAt(waits: readonly Wait[], t: number): Cause {
  for (const kind of CAUSES.slice(0, 6) as Wait["kind"][])
    if (waits.some((w) => w.kind === kind && covers(w, t))) return kind;
  return "idle";
}

// Milliseconds of each cause over all stalls (each stall walked in 1 ms steps).
export function stallCauses(
  stalls: readonly Stall[],
  waits: readonly Wait[],
): Record<Cause, number> {
  const out = Object.fromEntries(CAUSES.map((c) => [c, 0])) as Record<Cause, number>;
  for (const s of stalls) {
    const near = waits.filter((w) => w.end > s.start && w.start < s.end);
    for (let t = s.start; t < s.end; t++) out[causeAt(near, t)]++;
  }
  return out;
}

export type Part = "main" | "view" | "sound" | "details";

interface FileOf {
  index: number;
  part: Part;
  bytes: number;
}

// The manifest's chunk files by name: which chunk, which part, how many bytes.
export function chunkFiles(m: Manifest): Map<string, FileOf> {
  const out = new Map<string, FileOf>();
  m.chunks.forEach((c, index) => {
    out.set(c.file, { index, part: "main", bytes: c.bytes });
    for (const part of ["view", "sound", "details"] as const) {
      const f = c.tracks?.[part];
      if (f) out.set(f.file, { index, part, bytes: chunkBytes(c, part) });
    }
  });
  return out;
}

// The manifest file a URL asks for, if it is one.
function fileOfUrl(url: string, files: Map<string, FileOf>): string | null {
  const path = new URL(url, "http://x").pathname;
  const name = path.split("/").slice(-2).join("/");
  return files.has(name) ? name : null;
}

// When each chunk file was first complete in the browser (any request for it).
export function arrivals(resources: readonly Resource[], files: Map<string, FileOf>) {
  const out = new Map<string, number>();
  for (const r of resources) {
    const file = fileOfUrl(r.name, files);
    if (file) out.set(file, Math.min(out.get(file) ?? Number.POSITIVE_INFINITY, r.end));
  }
  return out;
}

// Game seconds held ahead of `frame` at `t`: the chunks from the play head's on,
// as long as every part the run used (the main file, and the tracks it fetched) had arrived.
export function heldAhead(
  m: Manifest,
  arrived: Map<string, number>,
  parts: readonly Part[],
  frame: number,
  t: number,
): number {
  const index = m.chunks.findLastIndex((c) => c.firstFrame <= frame + 1);
  let end = frame + 1;
  for (let k = Math.max(0, index); k < m.chunks.length; k++) {
    const c = m.chunks[k];
    if (!c) break;
    const names = parts.map((p) => (p === "main" ? c.file : c.tracks?.[p]?.file));
    if (!names.every((n) => n !== undefined && (arrived.get(n) ?? Number.POSITIVE_INFINITY) <= t))
      break;
    end = c.firstFrame + c.frames;
  }
  return Math.max(0, end - (frame + 1)) / m.frames.perSecond;
}

// The parts of a chunk the run fetched at all.
function partsUsed(arrived: Map<string, number>, files: Map<string, FileOf>): Part[] {
  const used = new Set<Part>(["main"]);
  for (const name of arrived.keys()) used.add((files.get(name) as FileOf).part);
  return [...used];
}

// Seconds held ahead at each sample: [seconds since playing started, game seconds ahead].
export function bufferedOverTime(run: RunData): [number, number][] {
  const files = chunkFiles(run.manifest);
  const arrived = arrivals(run.resources, files);
  const parts = partsUsed(arrived, files);
  return run.samples.map((s) => [
    Number(((s.t - run.playFrom) / 1000).toFixed(2)),
    Number(heldAhead(run.manifest, arrived, parts, s.frame, s.t).toFixed(2)),
  ]);
}

export interface Bytes {
  chunks: number;
  tracks: number;
  other: number; // the header, the manifest, side files, assets, the page
  duplicate: number; // a chunk file fetched again from the link
  aheadAtEnd: number; // chunk files fetched for frames after the last one played
}

// Bytes over the link (as transferred; cache hits are 0).
export function bytesFetched(run: RunData, lastFrame: number): Bytes {
  const files = chunkFiles(run.manifest);
  const out: Bytes = { chunks: 0, tracks: 0, other: 0, duplicate: 0, aheadAtEnd: 0 };
  const seen = new Set<string>();
  for (const r of run.resources) {
    const name = fileOfUrl(r.name, files);
    const f = name ? files.get(name) : undefined;
    if (!f || !name) {
      out.other += r.transferSize;
      continue;
    }
    if (f.part === "main") out.chunks += r.transferSize;
    else out.tracks += r.transferSize;
    if (r.transferSize === 0) continue;
    if (seen.has(name)) out.duplicate += r.transferSize;
    seen.add(name);
    if ((run.manifest.chunks[f.index]?.firstFrame ?? 0) > lastFrame)
      out.aheadAtEnd += r.transferSize;
  }
  return out;
}

const SHOWING = new Set(["starting", "buffering", "retrying", "offline"]);

// Was the stall shown to the viewer: did the playback buffer's status say it, at any
// sample during the stall (or the one just before its end)?
export function shown(stall: Stall, samples: readonly Sample[]): boolean {
  return samples.some(
    (s) =>
      s.t >= stall.start &&
      s.t <= stall.end &&
      s.buffer !== undefined &&
      (s.buffer.holding || SHOWING.has(s.buffer.state)),
  );
}

// The stalls the viewer was not told of.
export function silentStalls(run: RunData): Stall[] {
  return run.stalls.filter((s) => !shown(s, run.samples));
}
