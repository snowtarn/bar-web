// The Sound events of a recording, kept apart from the others (format7/sound.ts reads them). The
// decoder puts a frame's Sound events back among its events (after the others) while the sound is
// on, so the block's event ring has them as the engine wrote them, but for their order among the
// other events.

// A frame's Sound events, as event records (EventRecord, as words).
export interface SoundFrame {
  frame: number;
  events: Uint32Array;
}

// A frame's events with its Sound events after them, in `take(n)`'s words (a
// decoder's frame arena; a new array by default).
export function withSoundEvents(
  events: Uint32Array,
  sounds: Uint32Array,
  take: (n: number) => Uint32Array = (n) => new Uint32Array(n),
): Uint32Array {
  if (sounds.length === 0) return events;
  const out = take(events.length + sounds.length);
  out.set(events);
  out.set(sounds, events.length);
  return out;
}
