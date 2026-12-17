// Looking ahead over the recording's chunk sizes (the manifest lists
// them): what the stream needs from here at a playback speed, and how long
// playback would have to wait so that, at a given link speed, every chunk ahead
// arrives before it is played. Pure arithmetic over plain numbers.

// A chunk ahead, as far as the link is concerned.
export interface Ahead {
  firstFrame: number;
  frames: number;
  bytes: number; // all of its files the player needs (the main file and the tracks in use)
  missing: number; // of those, the bytes not held yet
}

export interface Link {
  bytesPerSecond: number;
  latencySeconds: number; // per request; requests overlap, so one per chunk is counted
}

// Seconds of the wall clock from the play head to `frame` at `speed`.
export function wallSeconds(frame: number, head: number, perSecond: number, speed: number): number {
  return (frame - head) / perSecond / speed;
}

// The seconds to wait before playing on from `head` so that every chunk in `ahead`
// (in order, fetched one after the other from now) arrives before it is played. 0: none.
export function waitNeeded(
  ahead: readonly Ahead[],
  head: number,
  perSecond: number,
  speed: number,
  link: Link,
): number {
  let arrival = 0;
  let worst = 0;
  for (const c of ahead) {
    if (c.missing > 0) arrival += link.latencySeconds + c.missing / link.bytesPerSecond;
    const playedAt = Math.max(0, wallSeconds(c.firstFrame, head, perSecond, speed));
    if (c.missing > 0) worst = Math.max(worst, arrival - playedAt);
  }
  return worst;
}

// Bytes a second the chunks in `ahead` need, all told, to arrive as they are played at `speed`.
export function needRate(ahead: readonly Ahead[], perSecond: number, speed: number): number {
  const bytes = ahead.reduce((n, c) => n + c.bytes, 0);
  const frames = ahead.reduce((n, c) => n + c.frames, 0);
  return frames > 0 ? bytes / (frames / perSecond / speed) : 0;
}

// The chunk of `ahead` that needs the most bytes a second, and that rate at speed 1.
export function heaviest(
  ahead: readonly Ahead[],
  perSecond: number,
): { firstFrame: number; bytesPerSecond: number } | null {
  let best: { firstFrame: number; bytesPerSecond: number } | null = null;
  for (const c of ahead) {
    const rate = c.bytes / (c.frames / perSecond);
    if (!best || rate > best.bytesPerSecond)
      best = { firstFrame: c.firstFrame, bytesPerSecond: rate };
  }
  return best;
}

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16];

// The highest of SPEEDS at which the link keeps up with `ahead` on average (null: not even the lowest).
export function sustainableSpeed(
  ahead: readonly Ahead[],
  perSecond: number,
  bytesPerSecond: number,
): number | null {
  const atOne = needRate(ahead, perSecond, 1);
  if (atOne <= 0) return SPEEDS.at(-1) ?? null;
  const fits = SPEEDS.filter((s) => atOne * s <= bytesPerSecond);
  return fits.at(-1) ?? null;
}
