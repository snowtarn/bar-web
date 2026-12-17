// The on-screen information's frame times: the last display frames' intervals in a ring
// allocated once, so that recording a frame allocates nothing (the overlay must not change what
// it measures).

const HISTORY = 120; // frames kept: two seconds at 60 frames a second
const GAP_MS = 1000; // a longer interval is a hidden page or a stall, not a frame time

export class FrameHistory {
  constructor(size = HISTORY) {
    this.intervals = new Float32Array(size);
    this.count = 0;
    this.next = 0;
    this.last = -1;
  }

  get size() {
    return this.intervals.length;
  }

  // now in ms.
  add(now) {
    const dt = now - this.last;
    if (this.last >= 0 && dt > 0 && dt < GAP_MS) {
      this.intervals[this.next] = dt;
      this.next = (this.next + 1) % this.intervals.length;
      if (this.count < this.intervals.length) this.count++;
    }
    this.last = now;
  }

  // Oldest first.
  at(i) {
    const size = this.intervals.length;
    return this.intervals[(this.next - this.count + i + size) % size];
  }

  // The first `count` slots are the ones kept, whatever their order.
  meanMs() {
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.intervals[i];
    return this.count > 0 ? sum / this.count : 0;
  }

  maxMs() {
    let max = 0;
    for (let i = 0; i < this.count; i++) max = Math.max(max, this.intervals[i]);
    return max;
  }

  clear() {
    this.count = 0;
    this.next = 0;
    this.last = -1;
  }
}

// readings: {at, value}; null before two.
export function ratePerSecond(previous, at, value) {
  if (!previous || at <= previous.at) return null;
  return ((value - previous.value) * 1000) / (at - previous.at);
}

// refresh, which allocates, runs only every `everyMs`.
export function frameTicker(history, everyMs, refresh) {
  let due = 0;
  return (now) => {
    history.add(now);
    if (now < due) return;
    due = now + everyMs;
    refresh(now);
  };
}
