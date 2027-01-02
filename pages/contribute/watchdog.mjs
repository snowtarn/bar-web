// Ends work that has gone silent. Silence is counted in ticks of a timer that were run through, not by
// the clock: a computer that slept wakes to one tick, and has lost nothing by it.

import { GameFailed } from "./game-failed.mjs";

const TICK_MS = 30_000;
const SILENT_TICKS = 10; // a slow computer reads the game's archives for minutes without a word

export class Silent extends GameFailed {
  constructor() {
    super("engine", "nothing was heard for minutes");
    this.name = "Silent";
  }
}

const REAL_TIMER = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) };

export function watchdog(onSilent, { ticks = SILENT_TICKS, timer = REAL_TIMER } = {}) {
  let silent = 0;
  const id = timer.set(() => {
    silent++;
    if (silent === ticks) onSilent(new Silent());
  }, TICK_MS);
  return {
    heard() {
      silent = 0;
    },
    stop: () => timer.clear(id),
  };
}
