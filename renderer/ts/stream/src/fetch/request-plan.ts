// Which of a recording's files to ask for next, in order: what the decoder waits for; then the
// next seconds of playback (each chunk's world file, then the chunk) at high priority; then, while
// the link would otherwise be idle, further chunks at low priority; never past the look-ahead limit
// in seconds or the budget in bytes. Pure: the buffer (playback-buffer.ts) asks.
import {
  type ColumnFile,
  chunkIndexOf,
  type Manifest,
  type ManifestChunk,
} from "../format/manifest.ts";

export type Priority = "high" | "low";

export interface Want {
  name: string;
  priority: Priority;
}

export interface PlanInput {
  manifest: Manifest;
  frame: number; // the play head (the last frame published)
  awaited: readonly string[]; // files the decoder waits for, not held
  taken: (name: string) => boolean; // held, being fetched, or waiting to be asked again
  heldBytes: number; // of the files held or being fetched from the play head's chunk on
  budgetBytes: number;
  urgentUntil: number; // frames up to here are fetched at high priority
  aheadUntil: number; // and nothing after this frame
  readAhead: boolean; // fetch anything not awaited (false until the first picture, and while hidden)
}

/** A chunk's files in the order they are wanted. */
export const chunkFiles = (c: ManifestChunk): ColumnFile[] => [c.world, c];

/** The files of the chunks from `first` on, each named once (some chunks share a world file). */
export function* filesFrom(m: Manifest, first: number) {
  const named = new Set<string>();
  for (const chunk of m.chunks.slice(first)) {
    const files = chunkFiles(chunk).filter((f) => !named.has(f.file));
    for (const f of files) named.add(f.file);
    yield { chunk, files };
  }
}

export function plan(input: PlanInput): Want[] {
  const out: Want[] = input.awaited.map((name) => ({ name, priority: "high" }));
  if (!input.readAhead) return out;
  const m = input.manifest;
  let bytes = input.heldBytes;
  for (const { chunk, files } of filesFrom(m, chunkIndexOf(m, input.frame + 1))) {
    if (chunk.firstFrame > input.aheadUntil) break;
    const urgent = chunk.firstFrame <= input.urgentUntil;
    for (const f of files) {
      if (input.taken(f.file) || input.awaited.includes(f.file)) continue;
      if (!urgent && bytes + f.unpacked > input.budgetBytes) return out;
      bytes += f.unpacked;
      out.push({ name: f.file, priority: urgent ? "high" : "low" });
    }
  }
  return out;
}
