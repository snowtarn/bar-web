// Where the cursor layer's parts come from: a recording's cursors track, fetched only once
// cursors are shown through `fetchFn` (the watch page's link gate, behind the stream: see
// watch/link-gate.mjs), each part by its hash so a cached copy is never stale; or, in the engine
// viewer, the track built from the replay file it already has. timeline() resolves to null when
// the replay has no cursors.

import {
  buildTrack,
  decodePart,
  INDEX_FILE,
  partArrays,
  TRACK_FORMAT,
  TRACK_VERSION,
} from "../data/track.mjs";
import { CursorTimeline } from "./timeline.mjs";

const RETRY_MS = 5000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A part that failed is asked for again at the first want after a pause: wants come many times a second.
class PartLoader {
  constructor(load) {
    this.load = load; // (k) -> Promise<decoded part k>
    this.pending = new Set();
  }

  want(timeline, frame) {
    for (const k of timeline.missing(frame)) {
      if (this.pending.has(k)) continue;
      this.pending.add(k);
      this.load(k)
        .then((part) => timeline.add(k, part))
        .catch(() => pause(RETRY_MS))
        .finally(() => this.pending.delete(k));
    }
  }
}

function readableIndex(index) {
  return index?.format === TRACK_FORMAT && index.version === TRACK_VERSION;
}

export class RecordedCursors {
  constructor(rec, fetchFn) {
    this.rec = rec;
    this.fetchFn = fetchFn;
    this.index = null;
    this.loading = null;
    this.parts = new PartLoader((k) => this.part(k));
    this.stats = { requests: 0, bytes: 0 };
  }

  timeline() {
    this.loading ??= this.readIndex();
    return this.loading;
  }

  async readIndex() {
    try {
      const response = await this.get(new URL(INDEX_FILE, this.rec));
      if (!response.ok) return null;
      const index = await response.json();
      if (!readableIndex(index)) return null;
      this.index = index;
      return new CursorTimeline(index);
    } catch {
      return null;
    }
  }

  async part(k) {
    const entry = this.index.parts[k];
    const url = new URL(entry.file, this.rec);
    url.search = `sha256=${entry.sha256}`;
    const response = await this.get(url);
    if (!response.ok) throw new Error(`${entry.file}: HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    this.stats.bytes += bytes.length;
    return decodePart(bytes, entry.firstFrame);
  }

  get(url) {
    this.stats.requests++;
    return this.fetchFn(url);
  }

  want(frame) {
    this.timeline().then((t) => t && this.parts.want(t, frame));
  }
}

export class ReplayFileCursors {
  // messages: data/replay-messages.mjs's decoding of the replay file
  constructor(messages) {
    const { index, parts } = buildTrack(messages, messages.lastFrame);
    this.parts = parts;
    this.ready = Promise.resolve(index.samples > 0 ? new CursorTimeline(index) : null);
    this.loader = new PartLoader(async (k) => partArrays(this.parts[k]));
  }

  timeline() {
    return this.ready;
  }

  want(frame) {
    this.ready.then((t) => t && this.loader.want(t, frame));
  }
}
