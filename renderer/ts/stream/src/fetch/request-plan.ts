// Which of a recording's files to ask for next, in order: what the
// decoder waits for; then the next seconds of playback (each chunk's main file
// and terrain file, then its view, sound and details tracks if in use) at high priority; then, while
// the link would otherwise be idle, further chunks' main files and view tracks,
// then their sound tracks, then their details tracks, at low priority (on a link
// with room, the tracks not in use for the next two chunks come before those);
// never past the look-ahead limit in
// seconds or the budget in bytes. Pure: the buffer (playback-buffer.ts) asks.
import {
  chunkIndexOf,
  type Manifest,
  type ManifestChunk,
  type ManifestFile,
  type Track,
} from "../format/manifest.ts";

export type Priority = "high" | "low";

export interface Want {
  name: string;
  priority: Priority;
}

export interface PlanInput {
  manifest: Manifest;
  frame: number; // the play head (the last frame published)
  speed: number;
  tracks: readonly Track[]; // in use
  awaited: readonly string[]; // files the decoder waits for, not held
  taken: (name: string) => boolean; // held, being fetched, or waiting to be asked again
  heldBytes: number; // of the files held or being fetched from the play head's chunk on
  budgetBytes: number;
  urgentUntil: number; // frames up to here are fetched at high priority
  aheadUntil: number; // and nothing after this frame
  readAhead: boolean; // fetch anything not awaited (false until the first picture, and while hidden)
  spareTracks: boolean; // the link has room: also the tracks not in use, for the next two chunks
}

const SPARE_CHUNKS = 2;

// The side tracks in the order they are wanted: the view track, then the sound track
// (a few kB a chunk, heard only if it is there in time), then the details track.
export const SIDE_TRACKS = ["view", "sound", "details"] as const;

// The tracks not in use, of the chunk at the play head and the next: small files that make
// turning on a team view or selecting a unit instant, on a link with room to spare.
function spare(input: PlanInput): Want[] {
  if (!input.spareTracks) return [];
  const m = input.manifest;
  const first = chunkIndexOf(m, input.frame + 1);
  const unused = SIDE_TRACKS.filter((t) => !input.tracks.includes(t));
  return m.chunks
    .slice(first, first + SPARE_CHUNKS)
    .flatMap((c) =>
      chunkFiles(c, unused).filter((p) => p.track !== null && unused.includes(p.track as never)),
    )
    .filter((p) => !input.taken(p.name))
    .map((p) => ({ name: p.name, priority: "low" as const }));
}

interface ChunkFile {
  name: string;
  bytes: number;
  held: number; // bytes of the budget it takes while it waits
  track: Track | null;
}

const chunkFile = ({ file, bytes, unpacked }: ManifestFile, track: Track | null): ChunkFile => ({
  name: file,
  bytes,
  held: unpacked ?? bytes,
  track,
});

// A chunk's files in the order they are wanted: its world file, the main file and its terrain
// file (part of the stream), then the tracks in use.
export function chunkFiles(c: ManifestChunk, tracks: readonly Track[]): ChunkFile[] {
  const out = [...(c.world ? [c.world] : []), c].map((f) => chunkFile(f, null));
  const terrain = c.tracks?.terrain;
  if (terrain) out.push(chunkFile(terrain, "terrain"));
  for (const track of SIDE_TRACKS) {
    const f = c.tracks?.[track];
    if (f && tracks.includes(track)) out.push(chunkFile(f, track));
  }
  return out;
}

// The files of the chunks from `first` on, each named once (some chunks share a world file).
export function* filesFrom(m: Manifest, first: number, tracks: readonly Track[]) {
  const named = new Set<string>();
  for (const chunk of m.chunks.slice(first)) {
    const files = chunkFiles(chunk, tracks).filter((f) => !named.has(f.name));
    for (const f of files) named.add(f.name);
    yield { chunk, files };
  }
}

export function plan(input: PlanInput): Want[] {
  const out: Want[] = input.awaited.map((name) => ({ name, priority: "high" as const }));
  if (!input.readAhead) return out;
  const m = input.manifest;
  const later: Want[] = [];
  const sounds: Want[] = [];
  const details: Want[] = [];
  let bytes = input.heldBytes;
  for (const { chunk, files } of filesFrom(m, chunkIndexOf(m, input.frame + 1), input.tracks)) {
    if (chunk.firstFrame > input.aheadUntil) break;
    const urgent = chunk.firstFrame <= input.urgentUntil;
    for (const file of files) {
      if (input.taken(file.name) || input.awaited.includes(file.name)) continue;
      if (!urgent && bytes + file.held > input.budgetBytes)
        return [...out, ...spare(input), ...later, ...sounds, ...details];
      bytes += file.held;
      const want = { name: file.name, priority: urgent ? ("high" as const) : ("low" as const) };
      if (urgent) out.push(want);
      else if (file.track === "details") details.push(want);
      else if (file.track === "sound") sounds.push(want);
      else later.push(want);
    }
  }
  return [...out, ...spare(input), ...later, ...sounds, ...details];
}
