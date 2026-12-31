// The engine's thread sleeps while a game file it opens is fetched (fallback.mjs): the game stands
// still, though the page may go on drawing. Told as a stall once the game runs.

import { gameTimeNow, track } from "../../usage/track.mjs";

export const TOLD_MS = 200; // the game stands still for six frames

// `entry`: {path, name} as the engine begins to wait, null once it goes on.
export function createFileWaits({ now = () => performance.now(), running = gameTimeNow } = {}) {
  let waiting = null; // {file, since}
  return (entry) => {
    if (entry) {
      waiting = { file: entry.name ?? entry.path, since: now() };
      return;
    }
    if (!waiting) return;
    const { file, since } = waiting;
    waiting = null;
    const ms = Math.round(now() - since);
    if (ms >= TOLD_MS && running() > 0) track("stall", { kind: "file-wait", ms, file });
  };
}
