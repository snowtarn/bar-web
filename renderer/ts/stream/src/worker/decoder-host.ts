// The decoder's side of the conversation (protocol.ts): decodes frames ahead of
// the page up to the frame it wants, but never more than the open's decodedAheadBytes
// (default MAX_BUFFERED_BYTES, decoded-ahead.ts) of frames the page has not drawn yet (the bounded buffer),
// seeks, adds tracks, and moves to the map's full heights once they arrived (asked for when
// the first picture is drawn, or at once without aheadAfterPicture).
// One request at a time: each is queued behind the one before. Between batches
// of frames it yields, so a seek is taken up within a batch.

import { type DecodedFrame, StreamDecoder } from "../decode/decoder.ts";
import type { BufferStatus } from "../fetch/buffer-status.ts";
import type { Source } from "../fetch/source.ts";
import type { Track } from "../format/manifest.ts";
import { MAX_BUFFERED_BYTES } from "./decoded-ahead.ts";
import type { DecoderReport, FromDecoder, OpenOptions, Port, ToDecoder } from "./protocol.ts";

interface HostOptions {
  heartbeat?: boolean; // report every STATS_MS even when idle or waiting on a fetch
}

const BATCH_MS = 8; // frames are sent at least this often while decoding
const STATS_MS = 1000;
const BUFFER_STATUS_MS = 250; // the buffer's status is sent at most this often, but at once when its state changes

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// A recording's file by its name: a chunk, one of a chunk's tracks, or other (the header).
export function fileKind(url: string): string {
  const track = /\.(view|details|sound|terrain)\.bin/.exec(url);
  if (track) return track[1] as string;
  return /\/chunks\//.test(url) ? "chunk" : "other";
}

// Requests and bytes transferred (0 when the browser's cache answered) by kind of file.
export function fetchedByKind(
  entries: { name: string; transferSize: number }[],
): Record<string, { requests: number; bytes: number }> {
  const out: Record<string, { requests: number; bytes: number }> = {};
  for (const e of entries) {
    const name = fileKind(e.name);
    const kind = out[name] ?? { requests: 0, bytes: 0 };
    out[name] = kind;
    kind.requests++;
    kind.bytes += e.transferSize || 0;
  }
  return out;
}

// What this thread fetched, as the browser counts it (its own resource timing).
function fetched(): {
  transferBytes: number;
  transfers: number;
  byKind: Record<string, { requests: number; bytes: number }>;
} {
  const entries = (globalThis.performance?.getEntriesByType?.("resource") ??
    []) as PerformanceResourceTiming[];
  return {
    transferBytes: entries.reduce((n, e) => n + (e.transferSize || 0), 0),
    transfers: entries.length,
    byKind: fetchedByKind(entries),
  };
}

export class DecoderHost {
  private readonly port: Port<ToDecoder, FromDecoder>;
  private readonly sourceOf: (recording: string, options: OpenOptions) => Source;
  private source: Source | null = null;
  private decoder: StreamDecoder | null = null;
  private work: Promise<void> = Promise.resolve();
  private seekId = 0;
  private latestSeek = 0; // the last seek asked for (taken up after the batch decoding now)
  private applied = -1;
  private upTo = -1;
  private readonly outstanding: { frame: number; bytes: number }[] = [];
  private outstandingBytes = 0;
  private maxOutstandingBytes = MAX_BUFFERED_BYTES;
  private pumping = false;
  private maxFrameMs = 0;
  private lastStats = 0;
  private statusDue: ReturnType<typeof setTimeout> | null = null;
  private readonly tracks = new Set<Track>(); // asked for by the page
  private heightsWanted = false; // the full heights may be fetched
  private heightsAsked = false;

  constructor(
    port: Port<ToDecoder, FromDecoder>,
    sourceOf: (recording: string, options: OpenOptions) => Source,
    options: HostOptions = {},
  ) {
    this.port = port;
    this.sourceOf = sourceOf;
    port.onmessage = (m) => this.receive(m);
    if (options.heartbeat) setInterval(() => this.report(), STATS_MS);
  }

  private receive(m: ToDecoder): void {
    if (m.type === "want") {
      this.want(m.applied, m.upTo);
      return;
    }
    if (m.type === "release") {
      for (const b of m.buffers) this.decoder?.pool.give(b);
      return;
    }
    if (this.toBuffer(m)) return;
    if (m.type === "seek") {
      this.latestSeek = m.id;
      this.source?.buffer?.seek(m.frame);
    }
    if (m.type === "track") {
      // the buffer fetches the track's files at once, not after the work queued before
      this.tracks.add(m.track);
      this.source?.buffer?.setTracks([...this.tracks]);
    }
    this.queue(async () => {
      if (m.type === "open") await this.open(m.recording, m.options);
      else if (m.type === "seek") await this.seek(m.id, m.frame);
      else if (m.type === "track") await this.track(m);
      else if (m.type === "untrack") this.required().removeTrack(m.track);
    });
  }

  // What the playback buffer is told at once (not behind the decoding).
  private toBuffer(m: ToDecoder): boolean {
    const buffer = this.source?.buffer;
    if (m.type === "playback") buffer?.setPlayback(m.speed, m.paused);
    else if (m.type === "visible") buffer?.setVisible(m.visible);
    else if (m.type === "drawn") {
      buffer?.startReadingAhead();
      this.wantHeights();
    } else if (m.type === "transfers") buffer?.addTransfers(m.transfers);
    else return false;
    return true;
  }

  private queue(task: () => Promise<void>): void {
    this.work = this.work.then(task).catch((error) => {
      this.port.post({ type: "error", message: `${error?.stack ?? error}` });
    });
  }

  private async open(recording: string, options: OpenOptions = {}): Promise<void> {
    const source = this.sourceOf(recording, options);
    this.source = source;
    this.maxOutstandingBytes = options.decodedAheadBytes ?? MAX_BUFFERED_BYTES;
    this.decoder = await StreamDecoder.open(source);
    source.buffer?.status.listen((status, previous) => this.bufferChanged(status, previous));
    if (!options.aheadAfterPicture) source.buffer?.startReadingAhead();
    const opened = this.decoder.opened();
    this.port.post({ type: "opened", opened });
    if (!options.aheadAfterPicture) this.heightsWanted = true;
    if (this.heightsWanted) this.askForHeights();
    if (source.buffer) this.postStatus(source.buffer.status.value);
  }

  // A change of state goes to the page at once; other changes at most every BUFFER_STATUS_MS.
  private bufferChanged(status: BufferStatus, previous: BufferStatus): void {
    if (status.state !== previous.state || status.holding !== previous.holding) {
      this.postStatus(status);
      return;
    }
    this.statusDue ??= setTimeout(() => {
      const latest = this.source?.buffer?.status.value;
      if (latest) this.postStatus(latest);
    }, BUFFER_STATUS_MS);
  }

  private postStatus(status: BufferStatus): void {
    if (this.statusDue !== null) clearTimeout(this.statusDue);
    this.statusDue = null;
    this.port.post({ type: "buffer", status });
  }

  private wantHeights(): void {
    this.heightsWanted = true;
    if (this.decoder) this.askForHeights();
  }

  // The full heights, once: when they arrived, the decoder moves to them between two batches,
  // from the last frame the page said it drew.
  private askForHeights(): void {
    const decoder = this.decoder;
    if (!decoder || this.heightsAsked) return;
    this.heightsAsked = true;
    decoder.loadFullHeights().then(
      () => this.queue(() => this.swapHeights()),
      (error) => this.warn(`the map's full heights did not load, the coarse ones stay: ${error}`),
    );
  }

  private async swapHeights(): Promise<void> {
    const swap = await this.required().swapHeights(this.applied);
    if (swap) this.port.post({ type: "heights", seek: this.seekId, swap }, [swap.heights.buffer]);
  }

  private warn(text: string): void {
    this.port.post({ type: "log", level: "warn", text });
  }

  private async seek(id: number, frame: number): Promise<void> {
    const d = this.required();
    this.seekId = id;
    this.outstanding.length = 0;
    this.outstandingBytes = 0;
    const seeked = await d.seek(frame);
    this.applied = seeked.frame;
    this.report(true);
    const ground = seeked.terrain.patches[0]; // its patches share one array
    this.port.post({ type: "seeked", id, seeked }, [
      seeked.packet,
      ...(ground ? [ground.heights.buffer] : []),
      ...seeked.before.map(({ words }) => words.buffer),
    ]);
  }

  private async track(m: Extract<ToDecoder, { type: "track" }>): Promise<void> {
    const decoder = this.required();
    const catchUp = decoder.addTrack(m.track, m.from);
    this.port.post({ type: "track", seek: this.seekId, track: m.track, catchUp: await catchUp });
  }

  private want(applied: number, upTo: number): void {
    this.source?.buffer?.setPlayHead(applied);
    this.applied = Math.max(this.applied, applied);
    this.upTo = upTo;
    while (this.outstanding.length > 0 && (this.outstanding[0]?.frame as number) <= this.applied)
      this.outstandingBytes -= this.outstanding.shift()?.bytes ?? 0;
    if (!this.pumping) this.queue(() => this.pump());
  }

  // Decodes frames until the page has enough, in batches.
  private async pump(): Promise<void> {
    const d = this.decoder;
    if (!d) return;
    this.pumping = true;
    const started = d.waits.time;
    try {
      while (
        !d.done &&
        this.latestSeek === this.seekId &&
        d.nextFrame <= this.upTo &&
        this.outstandingBytes < this.maxOutstandingBytes
      ) {
        const seek = this.seekId;
        const batch: DecodedFrame[] = [];
        const started = performance.now();
        while (
          !d.done &&
          d.nextFrame <= this.upTo &&
          this.outstandingBytes < this.maxOutstandingBytes &&
          performance.now() - started < BATCH_MS
        ) {
          const t = performance.now();
          const f = (await d.next()) as DecodedFrame;
          this.maxFrameMs = Math.max(this.maxFrameMs, performance.now() - t);
          batch.push(f);
          this.outstanding.push({ frame: f.frame, bytes: f.bytes });
          this.outstandingBytes += f.bytes;
        }
        this.port.post(
          { type: "frames", seek, frames: batch },
          batch.map((f) => f.packet),
        );
        this.report();
        await later(); // a seek or a want may be waiting
      }
    } finally {
      this.pumping = false;
      d.waits.note("decode", "", started, d.waits.time);
    }
  }

  private report(force = false): void {
    const now = performance.now();
    if ((!force && now - this.lastStats < STATS_MS) || !this.decoder) return;
    this.lastStats = now;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const stats: DecoderReport = {
      ...this.decoder.stats,
      ...fetched(),
      maxFrameMs: this.maxFrameMs,
      outstandingBytes: this.outstandingBytes,
      heapBytes: memory?.usedJSHeapSize ?? null,
      pumping: this.pumping,
      fetches: this.source?.report?.() ?? null,
      waits: this.decoder.waits.take(),
    };
    this.port.post({ type: "stats", stats });
  }

  private required(): StreamDecoder {
    if (!this.decoder) throw new Error("no recording open");
    return this.decoder;
  }
}
