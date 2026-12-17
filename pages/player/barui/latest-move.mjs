// Keeps at most one pointer move in the command ring: a newer move replaces one still waiting.
// The engine drains the ring only on its draw tick.

export function createLatestMove({ send, written, applied }) {
  let waiting = null;
  let inRing = 0; // the ring's `written` after the last move sent (0: none)
  const counts = { offered: 0, sent: 0, replaced: 0 };
  const free = () => inRing === 0 || applied() - inRing >= 0;
  const flush = () => {
    if (waiting === null || !free()) return;
    if (!send(waiting)) return;
    waiting = null;
    inRing = written();
    counts.sent++;
  };
  return {
    offer(line) {
      counts.offered++;
      if (waiting !== null) counts.replaced++;
      waiting = line;
      flush();
    },
    flush,
    drop() {
      waiting = null;
    },
    counts,
  };
}
