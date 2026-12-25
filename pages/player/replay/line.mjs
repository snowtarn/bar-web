// The line that the files of one load share. A file that gets no bytes while others do waits its
// turn: only when none of them has got anything for `stallMs` are the requests under way stuck,
// and are given up all at once. `onState("lost")` is told after `lostMs` of silence with files
// still to come, and "back" with the next byte.

const REAL_TIMER = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

export class Stalled extends Error {
  constructor(stallMs) {
    super(`no bytes for ${stallMs / 1000} s`);
    this.name = "Stalled";
  }
}

// A timer started anew by every call of again().
function silence(ms, then, timer) {
  let id;
  const stop = () => timer.clear(id);
  return {
    stop,
    again() {
      stop();
      id = timer.set(then, ms);
    },
  };
}

export function createLine({
  stallMs = 20_000,
  lostMs = 8000,
  timer = REAL_TIMER,
  onState = () => {},
} = {}) {
  const waiting = new Set(); // how to give up each request under way
  let files = 0;
  let heard = 0;
  let lost = false;
  const tell = (now) => {
    if (now === lost) return;
    lost = now;
    onState(lost ? "lost" : "back");
  };
  const giveUp = () => {
    const stuck = [...waiting];
    waiting.clear();
    for (const fail of stuck) fail(new Stalled(stallMs));
  };
  const stall = silence(stallMs, giveUp, timer);
  const loss = silence(lostMs, () => tell(true), timer);
  return {
    // Something came for one of the files.
    heard() {
      heard++;
      tell(false);
      if (files > 0) loss.again();
      if (waiting.size > 0) stall.again();
    },
    // How often something came, to compare with an earlier count.
    count: () => heard,
    // A file to come. Returns what to call once it is there or given up.
    enter() {
      files++;
      if (files === 1) loss.again();
      return () => {
        files--;
        if (files > 0) return;
        loss.stop();
        tell(false);
      };
    },
    // `promise`, or a Stalled once the line has been silent for too long.
    async within(promise) {
      let fail;
      const stalled = new Promise((_, reject) => {
        fail = reject;
      });
      waiting.add(fail);
      if (waiting.size === 1) stall.again();
      try {
        return await Promise.race([promise, stalled]);
      } finally {
        waiting.delete(fail);
        if (waiting.size === 0) stall.stop();
      }
    },
  };
}
