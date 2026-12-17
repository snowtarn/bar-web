// Samples the engine's heavily repeated errors and warnings. A call-in that fails, fails on every
// call: BAR's Christmas gadget logs a four-line traceback 10,000 times in a long game. Per kind of
// line (text after the stamp, numbers ignored) the first KEEP_PER_MINUTE each minute are kept with
// their tracebacks; the rest are counted, and one line gives the count when the minute ends.
//   sampler.accept(line) -> the lines to log now (none, the line, or a count and the line)
//   sampler.due() -> counts of finished minutes; sampler.drain() -> all counts

const KEEP_PER_MINUTE = 3;
export const WINDOW_MS = 60_000;

const ESCAPE = String.fromCharCode(27);
const COLOURS = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");
const STAMP = /^\[t=[^\]]*\](\[f=[^\]]*\])?\s*/;
const REPEATABLE = /\b(Error|Warning):/;

export class RepeatSampler {
  constructor(now = () => performance.now(), keep = KEEP_PER_MINUTE) {
    this.now = now;
    this.keep = keep;
    this.windows = new Map(); // kind -> {start, seen, dropped, text}
    this.dropping = false; // the last stamped line was left out: so is its traceback
  }

  accept(line) {
    const plain = line.replace(COLOURS, "");
    if (!STAMP.test(plain)) return this.dropping ? [] : [line];
    const text = plain.replace(STAMP, "");
    if (!REPEATABLE.test(text)) {
      this.dropping = false;
      return [line];
    }
    const counts = this.closeOld(this.now());
    const window = this.windowOf(text);
    window.seen++;
    this.dropping = window.seen > this.keep;
    if (this.dropping) window.dropped++;
    return this.dropping ? counts : [...counts, line];
  }

  due() {
    return this.closeOld(this.now());
  }

  drain() {
    return this.closeOld(Number.POSITIVE_INFINITY);
  }

  windowOf(text) {
    const kind = text.replace(/\d+/g, "N");
    let window = this.windows.get(kind);
    if (!window) {
      window = { start: this.now(), seen: 0, dropped: 0, text };
      this.windows.set(kind, window);
    }
    return window;
  }

  closeOld(now) {
    const counts = [];
    for (const [kind, window] of this.windows) {
      if (now - window.start < WINDOW_MS) continue;
      this.windows.delete(kind);
      if (window.dropped > 0) counts.push(countLine(window));
    }
    return counts;
  }
}

function countLine({ dropped, text }) {
  return `[page] ${dropped} more in that minute, left out with their tracebacks: ${text}`;
}
