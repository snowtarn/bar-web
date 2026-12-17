// What a recording asks of the link, from its manifest: each chunk's
// size and the rate it needs at speed 1, and the stretches the playback
// measurements play (the opening, a mid-game fight, the heaviest minute).

export interface ManifestFile {
  file: string;
  bytes: number;
}

export interface ManifestChunk extends ManifestFile {
  firstFrame: number;
  frames: number;
  tracks?: { view?: ManifestFile; sound?: ManifestFile; details?: ManifestFile };
}

export interface Manifest {
  replay: { id: string };
  frames: { first: number; last: number; perSecond: number };
  chunks: ManifestChunk[];
}

interface SizeSummary {
  chunks: number;
  min: number;
  median: number;
  p95: number;
  max: number;
  mean: number;
}

// The value at fraction `q` of the sorted values (nearest rank).
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[at] as number;
}

export function summarise(values: readonly number[]): SizeSummary {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((n, v) => n + v, 0);
  return {
    chunks: sorted.length,
    min: sorted[0] ?? 0,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    max: sorted.at(-1) ?? 0,
    mean: sorted.length ? sum / sorted.length : 0,
  };
}

// Mbit/s a chunk of `bytes` needs to arrive in its own playing time at speed 1.
export function mbitPerSecond(bytes: number, frames: number, perSecond: number): number {
  return (bytes * 8) / 1e6 / (frames / perSecond);
}

// The bytes of a chunk's main file, or of one of its tracks.
export function chunkBytes(c: ManifestChunk, part: "main" | "view" | "sound" | "details"): number {
  return part === "main" ? c.bytes : (c.tracks?.[part]?.bytes ?? 0);
}

export interface Stretch {
  name: string;
  second: number; // where it starts (the watch page's t=)
}

// The first chunk of the `count` consecutive chunks with the most bytes (main and tracks).
export function heaviestRun(m: Manifest, count: number): number {
  const sizes = m.chunks.map((c) => c.bytes + chunkBytes(c, "view") + chunkBytes(c, "details"));
  let best = 0;
  let bestSum = -1;
  for (let i = 0; i + count <= sizes.length; i++) {
    const sum = sizes.slice(i, i + count).reduce((n, v) => n + v, 0);
    if (sum > bestSum) [best, bestSum] = [i, sum];
  }
  return best;
}

const secondOf = (m: Manifest, frame: number) =>
  Math.floor((frame - m.frames.first) / m.frames.perSecond);

// The opening, a fight after the middle (`fightFrame`, from the statistics), and
// the heaviest minute (eight chunks of 8 s).
export function stretches(m: Manifest, fightFrame: number | null): Stretch[] {
  const heavy = m.chunks[heaviestRun(m, 8)]?.firstFrame ?? m.frames.first;
  return [
    { name: "opening", second: 0 },
    ...(fightFrame === null ? [] : [{ name: "mid fight", second: secondOf(m, fightFrame) }]),
    { name: "heaviest minute", second: secondOf(m, heavy) },
  ];
}

const mb = (bytes: number) => (bytes / 1e6).toFixed(3);

// A Markdown table of the chunks' sizes: main file, view and details tracks.
export function sizeTable(m: Manifest): string {
  const perSecond = m.frames.perSecond;
  const frames = m.chunks[0]?.frames ?? 240;
  const rows = (["main", "view", "details"] as const).map((part) => {
    const s = summarise(m.chunks.map((c) => chunkBytes(c, part)));
    const rate = (bytes: number) => mbitPerSecond(bytes, frames, perSecond).toFixed(2);
    return `| ${part} | ${s.chunks} | ${mb(s.min)} | ${mb(s.median)} | ${mb(s.p95)} | ${mb(s.max)} | ${rate(s.median)} | ${rate(s.p95)} | ${rate(s.max)} | ${rate(s.mean)} |`;
  });
  return [
    "| File | Chunks | Min MB | Median MB | p95 MB | Max MB | Mbit/s at median | at p95 | at max | mean |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows,
  ].join("\n");
}
