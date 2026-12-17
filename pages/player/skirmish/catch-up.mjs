// Catching up with a network game joined late: the engine skips its sleep while frames wait
// (engine: wasm/SleepSkip.cpp). The switch stays on all game, since the engine skips only with a
// backlog of over a second, so live play keeps its pace.

import { clock } from "../spectate/live-status.mjs";

const GAME_FPS = 30;

export function catchUpText(before, now, frame) {
  if (!before || !now || now.skipped <= before.skipped) return "";
  return `Catching up with the game: ${clock(frame / GAME_FPS)}`;
}

// `onCaughtUp(seconds)` hears how long each catch-up took.
export function watchCatchUp(
  sleep,
  status,
  frameNow,
  ms = 1000,
  { onCaughtUp = () => {}, clock = Date.now } = {},
) {
  sleep.set(true);
  let before = sleep.counts();
  let shown = "";
  let since = null; // when the catch-up shown began
  return setInterval(() => {
    const now = sleep.counts();
    const text = catchUpText(before, now, frameNow());
    before = now;
    if (text && since === null) since = clock();
    if (!text && since !== null) {
      onCaughtUp(Math.round((clock() - since) / 1000));
      since = null;
    }
    if (text === shown) return;
    if (text || status.textContent === shown) status.textContent = text;
    shown = text;
  }, ms);
}
