// What a chunk's track files have in common: a header of words (the track's
// magic and version, the chunk's first frame and frame count, then the track's
// own words) and the track's columns, which hold an entry for each of the
// chunk's frames (an empty one where the track has nothing).
import { ByteSink, type ByteSource } from "../format/columns.ts";

export interface TrackKind {
  name: string; // in error messages
  magic: number;
  version: number;
}

// A chunk's frames read one after the other (a decoder keeps the file's bytes, not its frames).
export interface TrackReader<F> {
  firstFrame: number;
  count: number;
  next(): F; // the frames from firstFrame on, in order
}

// The frames of a track with a state that a page catches up with.
export interface StateReader<F> extends TrackReader<F> {
  start: F; // the state at the chunk's start, as changes from nothing
}

interface TrackColumns<F> {
  frame(f: F): void;
  encode(sink: ByteSink): void;
}

interface TrackHeader {
  firstFrame: number;
  count: number;
  own: Uint32Array; // the track's own words
}

// The file of frames [firstFrame, firstFrame + count): the header, then `columns`
// given each frame (`empty(frame)` where `frames` has none) and encoded.
export function encodeTrackFile<F extends { frame: number }>(
  kind: TrackKind,
  { firstFrame, count }: { firstFrame: number; count: number },
  own: number[],
  columns: TrackColumns<F>,
  frames: F[],
  empty: (frame: number) => F,
): Uint8Array {
  const byFrame = new Map(frames.map((f) => [f.frame, f]));
  for (let i = 0; i < count; i++)
    columns.frame(byFrame.get(firstFrame + i) ?? empty(firstFrame + i));
  const sink = new ByteSink();
  sink.words(Uint32Array.of(kind.magic, kind.version, firstFrame >>> 0, count, ...own));
  columns.encode(sink);
  return sink.bytes();
}

// The header of a track file of `kind` (refused if it is of another kind or version).
export function readTrackHeader(source: ByteSource, kind: TrackKind): TrackHeader {
  const h = source.words();
  if (h[0] !== kind.magic) throw new Error(`not a ${kind.name} chunk (magic)`);
  if (h[1] !== kind.version) throw new Error(`${kind.name} chunk version ${h[1]}`);
  return { firstFrame: (h[2] as number) | 0, count: h[3] as number, own: h.subarray(4) };
}
