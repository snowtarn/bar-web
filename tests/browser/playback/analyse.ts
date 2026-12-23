// One playback run, read: its stalls and where their time went, the
// seconds of game time held ahead over time, and the bytes fetched and wasted.
// Pure: the page's report (pages/player/watch/playback-check.mjs) and the worker's and
// page's resource timing in, numbers out. Times are ms since the epoch.
import type { Manifest, ManifestChunk } from "./stretches.ts";

interface Stall {
  start: number;
  end: number;
  frame: number;
}

export interface Wait {
  kind: "chunk" | "view" | "details" | "sound" | "decode";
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
// precedence): waiting for a chunk's bytes, a track in it; decoding;
// or nothing (idle: the page had not asked, or a message was on its way).
export const CAUSES = ["chunk", "view", "sound", "details", "decode", "idle"] as const;
export type Cause = (typeof CAUSES)[number];

const covers = (w: Wait, t: number) => w.start <= t && t < w.end;

function causeAt(waits: readonly Wait[], t: number): Cause {
  for (const kind of CAUSES.slice(0, -1) as Wait["kind"][])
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

// The files a chunk is read from: its own, and the world file it shares.
function filesOf(m: Manifest, c: ManifestChunk): string[] {
  return [c.file, m.worlds[c.world]?.file ?? ""];
}

// The chunk and world files by name, each with the first frame it is needed for.
export function neededFrom(m: Manifest): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of m.chunks)
    for (const file of filesOf(m, c)) if (!out.has(file)) out.set(file, c.firstFrame);
  return out;
}

// The one of the recording's files that a URL asks for, if any.
function fileOfUrl(url: string, files: Map<string, number>): string | null {
  const path = new URL(url, "http://x").pathname;
  const name = path.split("/").slice(-2).join("/");
  return files.has(name) ? name : null;
}

// When each file was first complete in the browser (any request for it).
export function arrivals(m: Manifest, resources: readonly Resource[]): Map<string, number> {
  const files = neededFrom(m);
  const out = new Map<string, number>();
  for (const r of resources) {
    const file = fileOfUrl(r.name, files);
    if (file) out.set(file, Math.min(out.get(file) ?? Number.POSITIVE_INFINITY, r.end));
  }
  return out;
}

// Game seconds held ahead of `frame` at `t`: the chunks from the play head's on,
// as long as their files had arrived.
export function heldAhead(
  m: Manifest,
  arrived: Map<string, number>,
  frame: number,
  t: number,
): number {
  const held = (c: ManifestChunk) =>
    filesOf(m, c).every((f) => (arrived.get(f) ?? Number.POSITIVE_INFINITY) <= t);
  const from = Math.max(
    0,
    m.chunks.findLastIndex((c) => c.firstFrame <= frame + 1),
  );
  let end = frame + 1;
  for (const c of m.chunks.slice(from)) {
    if (!held(c)) break;
    end = c.firstFrame + c.frames;
  }
  return Math.max(0, end - (frame + 1)) / m.frames.perSecond;
}

// Seconds held ahead at each sample: [seconds since playing started, game seconds ahead].
export function bufferedOverTime(run: RunData): [number, number][] {
  const arrived = arrivals(run.manifest, run.resources);
  return run.samples.map((s) => [
    Number(((s.t - run.playFrom) / 1000).toFixed(2)),
    Number(heldAhead(run.manifest, arrived, s.frame, s.t).toFixed(2)),
  ]);
}

export interface Bytes {
  recording: number; // chunk and world files
  other: number; // the start file, the manifest, side files, assets, the page
  duplicate: number; // a chunk or world file fetched again from the link
  aheadAtEnd: number; // those fetched for frames after the last one played
}

// Bytes over the link (as transferred; cache hits are 0).
export function bytesFetched(run: RunData, lastFrame: number): Bytes {
  const files = neededFrom(run.manifest);
  const out: Bytes = { recording: 0, other: 0, duplicate: 0, aheadAtEnd: 0 };
  const seen = new Set<string>();
  for (const { name, transferSize } of run.resources) {
    const file = fileOfUrl(name, files);
    if (!file) {
      out.other += transferSize;
      continue;
    }
    out.recording += transferSize;
    if (transferSize === 0) continue;
    if (seen.has(file)) out.duplicate += transferSize;
    seen.add(file);
    if ((files.get(file) ?? 0) > lastFrame) out.aheadAtEnd += transferSize;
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
