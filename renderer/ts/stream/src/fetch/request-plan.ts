// Which of a recording's files to ask for next, in order: what the decoder waits for; then the
// next seconds of playback (each chunk's world file, then the chunk) at high priority; then, while
// the link would otherwise be idle, further chunks at low priority; never past the look-ahead limit
// in seconds or, whatever the priority, the chunks that fit the budget in bytes (chunksThatFit). Pure: the buffer (playback-buffer.ts) asks.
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
  budgetBytes: number;
  urgentUntil: number; // frames up to here are fetched at high priority
  aheadUntil: number; // and nothing after this frame
  readAhead: boolean; // fetch anything not awaited (false until the first picture, and while hidden)
}

/** A chunk's files in the order they are wanted. */
export const chunkFiles = (c: ManifestChunk): ColumnFile[] => [c.world, c];

interface ChunkFiles {
  chunk: ManifestChunk;
  files: ColumnFile[]; // those no chunk before it named (some chunks share a world file)
}

/** The files of the chunks from `first` on, each named once. */
export function* filesFrom(m: Manifest, first: number): Generator<ChunkFiles> {
  const named = new Set<string>();
  for (const chunk of m.chunks.slice(first)) {
    const files = chunkFiles(chunk).filter((f) => !named.has(f.file));
    for (const f of files) named.add(f.file);
    yield { chunk, files };
  }
}

/** The chunks from the one at the play head on that may be held at once: as many as fit the budget
 * unpacked, and the play head's own however large it is. */
export function* chunksThatFit(
  m: Manifest,
  frame: number,
  budgetBytes: number,
): Generator<ChunkFiles> {
  const first = chunkIndexOf(m, frame + 1);
  let bytes = 0;
  for (const next of filesFrom(m, first)) {
    bytes += next.files.reduce((n, f) => n + f.unpacked, 0);
    if (bytes > budgetBytes && next.chunk !== m.chunks[first]) return;
    yield next;
  }
}

export function plan(input: PlanInput): Want[] {
  const { manifest, frame, budgetBytes, awaited } = input;
  const out: Want[] = awaited.map((name) => ({ name, priority: "high" }));
  if (!input.readAhead) return out;
  for (const { chunk, files } of chunksThatFit(manifest, frame, budgetBytes)) {
    if (chunk.firstFrame > input.aheadUntil) break;
    const priority = chunk.firstFrame <= input.urgentUntil ? "high" : "low";
    for (const { file } of files)
      if (!input.taken(file) && !awaited.includes(file)) out.push({ name: file, priority });
  }
  return out;
}
