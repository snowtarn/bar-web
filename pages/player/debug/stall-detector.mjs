// Frame-time stalls, fed the page's clock: a slow frame (more than `slowMs` after the last)
// and no frame (none for `stallMs` while playing, said once; the slow frame ending it says
// how long). `reset` when drawing stops for a reason (paused, hidden) or starts again.

export class StallDetector {
  constructor({ slowMs = 100, stallMs = 1000 } = {}) {
    this.slowMs = slowMs;
    this.stallMs = stallMs;
    this.last = null;
    this.reportedStall = false;
  }

  reset(now) {
    this.last = now;
    this.reportedStall = false;
  }

  frameDrawn(now) {
    const gap = this.last === null ? 0 : now - this.last;
    this.reset(now);
    return gap > this.slowMs ? { kind: "slow-frame", gapMs: Math.round(gap) } : null;
  }

  check(now, playing) {
    if (!playing || this.last === null || this.reportedStall) return null;
    const gap = now - this.last;
    if (gap <= this.stallMs) return null;
    this.reportedStall = true;
    return { kind: "no-frame", sinceMs: Math.round(gap) };
  }
}
