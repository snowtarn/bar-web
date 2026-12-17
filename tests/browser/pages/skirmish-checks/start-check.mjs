// The page's start check (frames=N, a deploy's check): the game must start soon after it is
// drawn and then play N frames. A game that stays before its first frame (waiting in pregame,
// or an engine that never starts it) fails within START_LIMIT_MS rather than at the check's
// own timeout.

export const START_LIMIT_MS = 180_000;
const POLL_MS = 100;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Whether `condition` came true within `limitMs`.
async function within(condition, limitMs) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > limitMs) return false;
    await pause(POLL_MS);
  }
  return true;
}

// Resolves once the game (its frame: `frame()`) has played `frames` frames: {played}; or, when
// it did not start within `limitMs`, {error, played}.
export async function framesPlayed(frame, frames, limitMs = START_LIMIT_MS) {
  if (!(await within(() => frame() > 0, limitMs))) {
    const error = `the game did not start within ${limitMs / 1000} s of its first picture (frame ${frame()})`;
    return { error, played: frame() };
  }
  await within(() => frame() >= frames, Number.POSITIVE_INFINITY);
  return { played: frame() };
}
