// The round trip a page shows for a connection, from any transport's samples: the median of the
// recent ones, told from the third on and again only when it has moved enough to matter.

const RECENT = 5;
const FEWEST = 3; // the first, while the page still loads, is often slow
const MOVED_MS = 5;
const MOVED_SHARE = 0.1;
export const MAX_PING = 9999;

// Another page's number is taken only as this.
export const isPing = (ms) => Number.isInteger(ms) && ms > 0 && ms <= MAX_PING;

// Of an even count the lower one, since delays only add.
const medianOf = (values) => values.toSorted((a, b) => a - b)[(values.length - 1) >> 1];

const wholePing = (ms) => Math.min(MAX_PING, Math.max(1, Math.round(ms)));

const moved = (from, to) => Math.abs(to - from) >= Math.max(MOVED_MS, from * MOVED_SHARE);

export class PingMeter {
  #recent = [];
  #told = null;
  #onChange;

  constructor(onChange) {
    this.#onChange = onChange;
  }

  add(ms) {
    this.#recent = [...this.#recent, ms].slice(-RECENT);
    if (this.#recent.length < FEWEST) return;
    const ping = wholePing(medianOf(this.#recent));
    if (this.#told !== null && !moved(this.#told, ping)) return;
    this.#told = ping;
    this.#onChange(ping);
  }
}
