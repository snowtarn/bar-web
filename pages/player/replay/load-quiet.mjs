// Says so when a load has had no news for long: no new step, byte, engine line or frame. A
// request without a time limit, a lock another tab holds or a browser that never answers would
// otherwise leave the loading screen counting seconds. It is never a failure: a slow load goes
// on, and the words go as soon as anything moves.

export const QUIET_MS = 60_000;
// A longer gap between two looks is a page that did not run (locked phone, sleeping tab).
const FROZEN_MS = 5000;

export function createQuietWatch(start, quietMs = QUIET_MS) {
  let movedAt = start;
  let lookedAt = start;
  return {
    moved(now) {
      movedAt = now;
      lookedAt = now;
    },
    // Whether the load has been quiet for `quietMs` of the time the page ran.
    quiet(now) {
      if (now - lookedAt > FROZEN_MS) movedAt += now - lookedAt;
      lookedAt = now;
      return now - movedAt >= quietMs;
    },
  };
}

// (line.mjs) The files go on where they stopped (parts.mjs).
export const LOST_TEXT = "The connection is lost. The download goes on by itself when it is back.";

export const QUIET_TEXT =
  "Nothing has changed for a minute. A slow connection or an older device can take longer, and the start goes on. If it stays like this, try again.";
