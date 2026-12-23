// How fast the decoder turns a stretch of a recording into frames,
// without the network: the stretch's files are read into memory first, then
// decoded as the page's worker decodes them (StreamDecoder: a seek to the
// stretch's start, then frame after frame, each packet given back to the
// pool as the page gives it back). Used by the decode page (tests/browser/pages/decode, CPU throttled).
import { StreamDecoder } from "../decode/decoder.ts";
import { chunkFiles } from "../fetch/request-plan.ts";
import { MemorySource, type Source } from "../fetch/source.ts";
import { chunkIndexOf, type Manifest } from "../format/manifest.ts";

export interface Stretch {
  from: number; // the first frame (sought to)
  frames: number; // decoded after it
}

interface DecodeRate {
  from: number;
  frames: number;
  seekMs: number;
  decodeMs: number;
  framesPerSecond: number;
}

// The recording's files a stretch needs, held in memory.
export async function stretchInMemory(source: Source, stretch: Stretch): Promise<MemorySource> {
  const manifest = await source.manifest();
  const files = new Map<string, Uint8Array>();
  for (const name of stretchFiles(manifest, stretch)) files.set(name, await source.file(name));
  return new MemorySource(manifest, files);
}

function stretchFiles(m: Manifest, { from, frames }: Stretch): Set<string> {
  const last = Math.min(m.frames.last, from + frames);
  const chunks = m.chunks.slice(chunkIndexOf(m, from), chunkIndexOf(m, last) + 1);
  const files = [m.start, m.heights.coarse, ...chunks.flatMap(chunkFiles)];
  return new Set(files.map((f) => f.file));
}

// Decodes the stretch; `packet` sees each packet's bytes (the seek's first) before it goes back.
export async function decodeRate(
  source: Source,
  stretch: Stretch,
  packet: (bytes: Uint8Array) => void = () => {},
): Promise<DecodeRate> {
  const decoder = await StreamDecoder.open(source);
  decoder.opened();
  const sought = performance.now();
  const seeked = await decoder.seek(stretch.from);
  const seekMs = performance.now() - sought;
  packet(new Uint8Array(seeked.packet));
  const started = performance.now();
  let frames = 0;
  while (frames < stretch.frames) {
    const f = await decoder.next();
    if (!f) break;
    packet(new Uint8Array(f.packet, 0, f.bytes));
    decoder.pool.give(f.packet);
    frames++;
  }
  const decodeMs = performance.now() - started;
  return {
    from: seeked.frame,
    frames,
    seekMs,
    decodeMs,
    framesPerSecond: (frames / decodeMs) * 1000,
  };
}
