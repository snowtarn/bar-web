// Gate for the page's own requests on a shared link: ranked, at most two at a time (one while
// the replay stream is short), low priority, so none starves the stream (docs/site.md). Ranks:
//   needed  what the first picture waits for: at once
//   side    statistics and cameras
//   cursors the players' cursors (only while shown)
//   asset   models, icons, textures, ground
//   sound   the recording's sound files
//   music   BAR's music: last of all

const RANKS = ["needed", "side", "cursors", "asset", "sound", "music"];
const MAX_IN_FLIGHT = 2;
const MAX_IN_FLIGHT_SHORT = 1;

export function streamShort(status) {
  return (
    status !== null && (status.holding || status.state === "retrying" || status.state === "offline")
  );
}

export class LinkGate {
  constructor(fetchFn) {
    this.fetchFn = (url, init) => fetchFn(url, init); // not as a method: the browser's fetch needs its own `this`
    this.short = false;
    this.inFlight = 0;
    this.waiting = [];
    this.stats = { requests: 0, waited: 0, needed: 0 };
    this.fetch = this.at("asset");
  }

  at(rank) {
    if (!RANKS.includes(rank)) throw new Error(`no such rank: ${rank}`);
    return (url, init = {}) => this.request(url, init, rank);
  }

  setShort(short) {
    this.short = short;
    this.next();
  }

  get limit() {
    return this.short ? MAX_IN_FLIGHT_SHORT : MAX_IN_FLIGHT;
  }

  async request(url, init, rank) {
    this.stats.requests++;
    if (rank === "needed") {
      this.stats.needed++;
      return this.fetchFn(url, init);
    }
    await this.slot(rank);
    try {
      return await this.fetchFn(url, { ...init, priority: "low" });
    } finally {
      this.inFlight--;
      this.next();
    }
  }

  slot(rank) {
    if (this.inFlight < this.limit) {
      this.inFlight++;
      return Promise.resolve();
    }
    this.stats.waited++;
    return new Promise((resolve) => this.waiting.push({ rank: RANKS.indexOf(rank), resolve }));
  }

  next() {
    while (this.waiting.length > 0 && this.inFlight < this.limit) {
      this.inFlight++;
      this.waiting.splice(this.bestWaiting(), 1)[0].resolve();
    }
  }

  bestWaiting() {
    return this.waiting.reduce((best, w, i, all) => (w.rank < all[best].rank ? i : best), 0);
  }

  follow(player) {
    player.connection.listen((status) => this.setShort(streamShort(status)));
    return this;
  }
}

// The page's early fetches of the recording's files, as transfers for the buffer's first speed estimate.
export function recordingTransfers(
  rec,
  toTransfer,
  entries = performance.getEntriesByType("resource"),
) {
  return entries.filter((e) => e.name.startsWith(rec)).map(toTransfer);
}
