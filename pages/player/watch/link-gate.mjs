// Gate for the page's own requests on a shared link: ranked, low priority, so none starves the
// stream (docs/recorded-stream.md). How many downloads at a time follows what the stream holds:
//   short of data        one small file
//   under AHEAD_SECONDS  small ones until SMALL_BYTES.behind are under way: about what a link
//                        carries in a round trip, so that it is never idle between two
//   more                 small ones until SMALL_BYTES.ahead, and beside them large ones
// A large file waits while one of a better rank does, and until the stream is ahead also for
// those under way.
// Ranks:
//   needed  what the first picture waits for: at once
//   side    statistics and cameras
//   cursors the players' cursors (only while shown)
//   model   models, their textures' previews and icons: units are boxes without
//   asset   textures, ground
//   sound   the recording's sound files
//   music   BAR's music: last of all

import { collect } from "../../../renderer/ts/stream/dist/index.js";

const RANKS = ["needed", "side", "cursors", "model", "asset", "sound", "music"];
const AHEAD_SECONDS = 10; // of the viewer's time: more than a whole chunk (8 s) after the one played
const LARGE_FILE = 512 << 10; // bytes from which a file is large
const MAX_LARGE = 2;
const SMALL_BYTES = { behind: 64 << 10, ahead: 256 << 10 };
const MAX_SMALL = 6; // fewer than the model loader asks for, so the gate sees that models wait
const SIDE_BYTES = 40 << 10; // an average side or cursor file (their sizes are not listed)
const SILENT_MS = 30_000; // a request that brings nothing for this long lets its slot go

const unlistedSize = (rank) =>
  rank === "side" || rank === "cursors" ? SIDE_BYTES : Number.POSITIVE_INFINITY;

export function streamShort(status) {
  return (
    status !== null && (status.holding || status.state === "retrying" || status.state === "offline")
  );
}

// Whether the stream holds enough to share the link with more of the page's files.
export function streamAhead(status) {
  return status !== null && status.aheadSeconds / status.speed >= AHEAD_SECONDS;
}

// The answer with its body read: a slot is held for the download, whatever the caller does with it.
async function whole(response, onProgress) {
  if (!response.body) return response;
  const { status, statusText, headers } = response;
  return new Response(await collect(response.body, onProgress), { status, statusText, headers });
}

export class LinkGate {
  constructor(fetchFn) {
    this.fetchFn = (url, init) => fetchFn(url, init); // not as a method: the browser's fetch needs its own `this`
    this.short = false;
    this.ahead = false;
    this.large = 0; // in flight
    this.small = { count: 0, bytes: 0 };
    this.waiting = [];
    this.stats = { requests: 0, waited: 0, needed: 0 };
    this.fetch = this.at("asset");
  }

  at(rank) {
    if (!RANKS.includes(rank)) throw new Error(`no such rank: ${rank}`);
    return (url, init = {}) => this.request(url, init, rank);
  }

  // What the stream holds: short of data, or well ahead.
  setStream({ short = false, ahead = false }) {
    this.short = short;
    this.ahead = ahead;
    this.next();
  }

  // Whether a request may start beside those in flight.
  fits({ rank, size }) {
    return size > LARGE_FILE ? this.fitsLarge(rank) : this.fitsSmall();
  }

  fitsLarge(rank) {
    if (this.waiting.some((w) => w.rank < rank)) return false;
    return this.ahead ? this.large < MAX_LARGE : this.large + this.small.count === 0;
  }

  fitsSmall() {
    const { count, bytes } = this.small;
    if (this.short) return count === 0;
    return count < MAX_SMALL && bytes < (this.ahead ? SMALL_BYTES.ahead : SMALL_BYTES.behind);
  }

  // One more (by: 1) or one fewer (-1) of `size` bytes in flight.
  count(size, by) {
    if (size > LARGE_FILE) {
      this.large += by;
      return;
    }
    this.small.count += by;
    this.small.bytes += by * size;
  }

  // init.size: the file's bytes when known.
  async request(url, { size: listed, ...init }, rank) {
    const size = listed ?? unlistedSize(rank);
    this.stats.requests++;
    if (rank === "needed") {
      this.stats.needed++;
      return this.fetchFn(url, init);
    }
    await this.slot(rank, size);
    const slot = this.heldSlot(size);
    try {
      return await whole(await this.fetchFn(url, { ...init, priority: "low" }), slot.keep);
    } finally {
      slot.free();
    }
  }

  // A slot taken: free() gives it back, once, and so does SILENT_MS without a keep().
  heldSlot(size) {
    let timer = null;
    const free = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      this.count(size, -1);
      this.next();
    };
    const keep = () => {
      if (timer === null) return;
      clearTimeout(timer);
      timer = setTimeout(free, SILENT_MS);
    };
    timer = setTimeout(free, SILENT_MS);
    return { keep, free };
  }

  slot(rankName, size) {
    const wanted = { rank: RANKS.indexOf(rankName), size };
    if (this.fits(wanted)) {
      this.count(size, 1);
      return Promise.resolve();
    }
    this.stats.waited++;
    return new Promise((resolve) => this.waiting.push({ ...wanted, resolve }));
  }

  next() {
    for (let best = this.bestWaiting(); best; best = this.bestWaiting()) {
      this.waiting.splice(this.waiting.indexOf(best), 1);
      this.count(best.size, 1);
      best.resolve();
    }
  }

  // The first of the best rank among those that may start now.
  bestWaiting() {
    return this.waiting
      .filter((w) => this.fits(w))
      .reduce((best, w) => (best && best.rank <= w.rank ? best : w), null);
  }

  follow(player) {
    player.connection.listen((status) =>
      this.setStream({ short: streamShort(status), ahead: streamAhead(status) }),
    );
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
