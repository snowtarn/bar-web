// How a track is read: what a chunk holds beside its frames.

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
