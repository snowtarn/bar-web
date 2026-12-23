// The playback buffer: decides which of a recording's files to fetch
// and when (request-plan.ts), apart from decoding and from the player's clock.
// It fetches whole files and keeps each one's bytes until a reader takes them or the play head
// passes its chunk: those of format 6 packed again (packed.ts), those of format 7, a fifth as large
// unpacked, as they are. A file read again later (a seek back) comes from the
// browser's HTTP cache, which a private window keeps small. It keeps a measured link speed
// (throughput.ts), looks ahead over the manifest's chunk sizes (look-ahead.ts),
// holds playback when it runs low and lets it go on once enough is held again,
// retries failed requests with a growing pause and gives up on a request that
// stalls; and it says all it knows in a status (buffer-status.ts). No GPU, no
// DOM: a clock and a network are given (network.ts), so tests run it on fakes.

import { chunkIndexOf, type Manifest, type Track } from "../format/manifest.ts";
import { type BufferState, type BufferStatus, statusDiffers, Watched } from "./buffer-status.ts";
import {
  type Ahead,
  heaviest,
  type Link,
  needRate,
  sustainableSpeed,
  waitNeeded,
} from "./look-ahead.ts";
import { type Clock, type Fetched, HttpError, type Network } from "./network.ts";
import type { Kept } from "./packed.ts";
import {
  chunkFiles,
  filesFrom,
  type Priority,
  plan,
  SIDE_TRACKS,
  type Want,
} from "./request-plan.ts";
import { ThroughputMeter, type Transfer } from "./throughput.ts";

export interface BufferOptions {
  budgetBytes: number; // compressed chunk files held ahead of the play head, at most (UNPACKED_BUDGET)
  targetSeconds: number; // wall seconds ahead fetched at high priority
  aheadSeconds: number; // wall seconds ahead fetched at most while playing
  pausedAheadSeconds: number; // and while paused
  lowSeconds: number; // playback is held when less than this is held ahead
  resumeSeconds: number; // and goes on when at least this much (or what the look-ahead asks) is held
  horizonSeconds: number; // the look-ahead's reach
  maxInFlight: number; // requests at once
  maxInFlightLow: number; // of which low-priority ones (fetching ahead while the link is free)
  firstByteTimeoutMs: number; // a request with no answer this long is given up and asked again
  stallTimeoutMs: number; // a request whose body stops this long, too
  backoffMs: number; // the first pause before asking again; doubles up to maxBackoffMs
  maxBackoffMs: number;
}

// 16 MB on a phone: the 8v8's heaviest minute is about 19 MB of chunk
// files and tracks, its average minute 6.4 MB; so two to three minutes of an
// average stretch, and a seek away wastes at most that much of a mobile data plan.
export const PHONE_BUDGET_BYTES = 16 << 20;
// 32 MB on a computer: more held ahead gains little, and the HTTP cache that holds
// it may be small (a private window's is in memory: at 64 MB ahead the 8v8 at 2x had
// 15 MB of chunks evicted before they were played, and fetched them again).
export const COMPUTER_BUDGET_BYTES = 32 << 20;

// Files that say their unpacked size (format 7) are kept unpacked and count as that, against this
// many times the budget: about the memory that format 6's take, packed again. On a phone it holds 80 s
// of an 8v8's heaviest minutes (26 MB each, an average one is 10 MB), on a computer all of aheadSeconds.
const UNPACKED_BUDGET = 2;

const DEFAULT_OPTIONS: BufferOptions = {
  budgetBytes: PHONE_BUDGET_BYTES,
  targetSeconds: 20,
  aheadSeconds: 120,
  pausedAheadSeconds: 600,
  lowSeconds: 1,
  resumeSeconds: 2,
  horizonSeconds: 120,
  maxInFlight: 3,
  maxInFlightLow: 2,
  firstByteTimeoutMs: 15_000,
  stallTimeoutMs: 10_000,
  backoffMs: 500,
  maxBackoffMs: 8000,
};

const LARGE_BYTES = 128 * 1024; // a file at least this large is fetched alone (beside small ones)
const NEED_WINDOW_SECONDS = 60;
const SPARE_FACTOR = 2; // the link has room for the tracks not in use above this much of the need
const WAIT_MARGIN = 1.25; // the look-ahead's wait, made longer for the estimate's errors // "what the stream needs here": the next minute at this speed
const FATAL_AFTER = 3; // a file the server refuses (HTTP 4xx) this often fails for good

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

interface Request {
  abort: AbortController;
  priority: Priority;
  lastProgress: number;
  answered: boolean;
}

interface FileState {
  held: boolean;
  request: Request | null;
  failures: number;
  retryAt: number | null; // asked again from then
  error: Error | null; // failed for good
  waiters: Waiter[];
  kept: Kept | null; // its bytes, fetched and not yet taken by a reader nor passed by the play head
}

const mbit = (bytesPerSecond: number) => (bytesPerSecond * 8) / 1e6;
const round = (v: number, places = 2) => Number(v.toFixed(places));

export class PlaybackBuffer {
  readonly status: Watched<BufferStatus>;
  private readonly manifest: Manifest;
  private readonly network: Network;
  private readonly clock: Clock;
  private readonly urlOf: (name: string) => string;
  private readonly options: BufferOptions;
  private readonly unpacked: boolean; // the files are kept as they are, and forgotten once let go
  private readonly budget: number;
  private readonly meter = new ThroughputMeter();
  private readonly files = new Map<string, FileState>();
  private readonly sizes = new Map<string, number>(); // every file the manifest lists, by name
  private readonly chunkOfFile = new Map<string, number>(); // each chunk file's chunk index
  private readonly kept = new Set<string>(); // the files whose bytes are kept for a reader
  private readonly awaited: string[] = []; // in the order asked
  private tracks: Track[] = [];
  private frame: number;
  private speed = 1;
  private paused = false;
  private visible = true;
  private readAheadStarted = false;
  private phase: "starting" | "playing" | "buffering" = "starting";
  private rebuffers = 0;
  private retries = 0;
  private lastError: string | null = null;
  private stopTimer: (() => void) | null = null;
  private closed = false;

  constructor(
    manifest: Manifest,
    network: Network,
    clock: Clock,
    urlOf: (name: string) => string,
    options: Partial<BufferOptions> = {},
  ) {
    this.manifest = manifest;
    this.network = network;
    this.clock = clock;
    this.urlOf = urlOf;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.unpacked = manifest.chunks[0]?.unpacked !== undefined;
    this.budget = this.options.budgetBytes * (this.unpacked ? UNPACKED_BUDGET : 1);
    this.frame = manifest.frames.first - 1;
    this.sizes.set(manifest.header.file, manifest.header.bytes);
    for (const f of manifest.heights ? [manifest.heights.coarse, manifest.heights.full] : [])
      this.sizes.set(f.file, f.bytes);
    manifest.chunks.forEach((c, k) => {
      for (const p of chunkFiles(c, SIDE_TRACKS)) {
        this.sizes.set(p.name, p.bytes);
        this.chunkOfFile.set(p.name, k);
      }
    });
    this.status = new Watched(this.describe(this.measure()), statusDiffers);
    this.tick();
  }

  // ---- what the player and the decoder say ----

  // Resolves once `name` is held (fetched to its end); asks for it first if it is not.
  ready(name: string): Promise<void> {
    const f = this.file(name);
    if (f.held) return Promise.resolve();
    if (f.error) f.error = null; // asked again: try again
    return new Promise((resolve, reject) => {
      f.waiters.push({ resolve, reject });
      if (!this.awaited.includes(name)) this.awaited.push(name);
      this.pump();
    });
  }

  // The bytes of `name` once it is held, handed over once: null when they were taken or
  // passed already (then read it from the cache).
  async take(name: string): Promise<Kept | null> {
    await this.ready(name);
    const f = this.file(name);
    const kept = f.kept;
    f.kept = null;
    this.kept.delete(name);
    return kept;
  }

  // The play head: the last frame published.
  setPlayHead(frame: number): void {
    this.frame = frame;
    this.dropPassed();
    this.pump();
  }

  setPlayback(speed: number, paused: boolean): void {
    this.speed = speed > 0 ? speed : this.speed;
    this.paused = paused;
    this.pump();
  }

  // A hidden page fetches nothing new (what is under way finishes).
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.pump();
  }

  setTracks(tracks: readonly Track[]): void {
    this.tracks = [...tracks];
    this.pump();
  }

  // Transfers the page made on the same link (the recording's first files, asked for
  // before this buffer existed): they tell the link's speed before playback starts.
  addTransfers(transfers: readonly Transfer[]): void {
    for (const t of transfers) this.meter.add(t);
    this.pump();
  }

  // Nothing is fetched ahead before the first picture is drawn.
  startReadingAhead(): void {
    this.readAheadStarted = true;
    this.pump();
  }

  // Playback goes on from `frame`: what is no longer wanted is cancelled (not what the decoder
  // waits for: its work before the seek ends first), what is held stays.
  seek(frame: number): void {
    this.frame = frame - 1;
    this.phase = "starting";
    const waitedFor = (name: string) => (this.files.get(name)?.waiters.length ?? 0) > 0;
    this.awaited.splice(0, this.awaited.length, ...this.awaited.filter(waitedFor));
    for (const [name, f] of this.files) if (f.request && !this.stillWanted(name)) this.cancel(f);
    this.dropPassed();
    if (this.unpacked) this.dropUnwanted();
    this.pump();
  }

  close(): void {
    this.closed = true;
    this.stopTimer?.();
    for (const f of this.files.values()) if (f.request) this.cancel(f);
  }

  // ---- deciding ----

  private pump(): void {
    if (this.closed) return;
    const wants = this.plan();
    const inFlight = () => this.inFlight();
    const lowInFlight = () =>
      [...this.files.values()].filter((f) => f.request?.priority === "low").length;
    // One large file at a time, and none while the decoder waits for a file: parallel
    // requests share the link, so a large one beside a needed one makes both late.
    const waiting = this.awaited.some((n) => !this.files.get(n)?.held);
    let large = [...this.files].filter(([n, f]) => f.request && this.isLarge(n)).length;
    for (const want of wants) {
      if (inFlight() >= this.options.maxInFlight) break;
      if (
        want.priority === "low" &&
        (inFlight() >= this.options.maxInFlightLow || lowInFlight() >= this.options.maxInFlightLow)
      )
        break;
      const isLarge = this.isLarge(want.name);
      if (isLarge && !this.awaited.includes(want.name) && (large > 0 || waiting)) continue;
      if (isLarge) large++;
      this.start(want);
    }
    this.updateStatus();
  }

  // The link carries at least twice what the stream needs here at this speed.
  private roomToSpare(): boolean {
    const link = this.linkOrNull();
    const fps = this.manifest.frames.perSecond;
    const need = needRate(this.lookAhead(NEED_WINDOW_SECONDS), fps, this.speed);
    return link !== null && link.bytesPerSecond >= SPARE_FACTOR * need;
  }

  private isLarge(name: string): boolean {
    return (this.sizes.get(name) ?? Number.POSITIVE_INFINITY) >= LARGE_BYTES;
  }

  private plan(): Want[] {
    const fps = this.manifest.frames.perSecond;
    const wall = (seconds: number) => this.frame + seconds * this.speed * fps;
    const look = this.lookAhead(this.options.horizonSeconds);
    const late = this.linkOrNull() !== null && this.waitFor(look) > 0;
    const ahead = this.paused ? this.options.pausedAheadSeconds : this.options.aheadSeconds;
    const wants = plan({
      manifest: this.manifest,
      frame: this.frame,
      speed: this.speed,
      tracks: this.tracks,
      awaited: this.awaited.filter((n) => this.wanted(n)),
      taken: (name) => !this.wanted(name),
      heldBytes: this.heldBytes(true),
      budgetBytes: this.budget,
      urgentUntil: wall(this.options.targetSeconds),
      aheadUntil: wall(ahead),
      readAhead: this.readAheadStarted && this.visible,
      spareTracks: this.roomToSpare(),
    });
    // A heavy stretch ahead that the link would deliver late: fetch for it at full speed now.
    return late ? wants.map((w) => ({ ...w, priority: "high" })) : wants;
  }

  // A file that is neither held, nor being fetched, nor waiting to be asked again, nor failed for good.
  private wanted(name: string): boolean {
    const f = this.files.get(name);
    if (!f) return true;
    return (
      !f.held &&
      !f.request &&
      f.error === null &&
      (f.retryAt === null || f.retryAt <= this.clock.now())
    );
  }

  // A file being fetched that playback from the play head still needs.
  private stillWanted(name: string): boolean {
    if (this.awaited.includes(name)) return true;
    const until =
      this.frame + this.options.aheadSeconds * this.speed * this.manifest.frames.perSecond;
    const m = this.manifest;
    for (
      let k = chunkIndexOf(m, this.frame + 1);
      (m.chunks[k]?.firstFrame ?? Infinity) <= until;
      k++
    )
      if (this.parts(k).some((p) => p.name === name)) return true;
    return false;
  }

  // ---- fetching ----

  private file(name: string): FileState {
    let f = this.files.get(name);
    if (!f) {
      f = {
        held: false,
        request: null,
        failures: 0,
        retryAt: null,
        error: null,
        waiters: [],
        kept: null,
      };
      this.files.set(name, f);
    }
    return f;
  }

  private start(want: Want): void {
    const f = this.file(want.name);
    const request: Request = {
      abort: new AbortController(),
      priority: want.priority,
      lastProgress: this.clock.now(),
      answered: false,
    };
    f.request = request;
    f.retryAt = null;
    this.network
      .fetch(this.urlOf(want.name), {
        signal: request.abort.signal,
        priority: want.priority,
        asItIs: () => this.unpacked || f.waiters.length > 0 || this.isNext(want.name),
        onProgress: () => {
          request.lastProgress = this.clock.now();
          request.answered = true;
        },
      })
      .then(
        (done) => this.arrived(want.name, f, request, done),
        (error) => this.failed(want.name, f, request, error),
      );
  }

  // A file of the chunk at the play head or the one after it.
  private isNext(name: string): boolean {
    const chunk = this.chunkOfFile.get(name) ?? Number.POSITIVE_INFINITY;
    return chunk <= chunkIndexOf(this.manifest, this.frame + 1) + 1;
  }

  private arrived(name: string, f: FileState, request: Request, done: Fetched): void {
    if (f.request !== request) return; // cancelled meanwhile
    f.request = null;
    f.held = true;
    f.failures = 0;
    f.kept = done.kept;
    if (done.kept) this.kept.add(name);
    this.meter.add(done.transfer);
    this.removeAwaited(name);
    for (const w of f.waiters.splice(0)) w.resolve();
    this.pump();
  }

  private failed(name: string, f: FileState, request: Request, error: unknown): void {
    if (f.request !== request) return; // cancelled meanwhile (a seek)
    f.request = null;
    f.failures++;
    this.retries++;
    this.lastError = `${name}: ${error instanceof Error ? error.message : error}`;
    if (error instanceof HttpError && isRefusal(error.status) && f.failures >= FATAL_AFTER) {
      f.error = error;
      this.removeAwaited(name);
      for (const w of f.waiters.splice(0)) w.reject(error);
    } else {
      const pause = Math.min(
        this.options.maxBackoffMs,
        this.options.backoffMs * 2 ** (f.failures - 1),
      );
      f.retryAt = this.clock.now() + pause;
      this.clock.after(pause, () => this.pump());
    }
    this.pump();
  }

  private cancel(f: FileState): void {
    f.request?.abort.abort();
    f.request = null;
  }

  // Bytes of chunks wholly before the play head are let go: a seek back reads them from the cache.
  private dropPassed(): void {
    for (const name of this.unpacked ? this.heldFiles() : this.kept)
      if (this.hasPassed(name)) this.letGo(name);
  }

  // What a seek leaves behind further on: it would take the budget of what is played now.
  private dropUnwanted(): void {
    for (const name of this.heldFiles()) if (!this.stillWanted(name)) this.letGo(name);
  }

  private heldFiles(): string[] {
    return [...this.chunkOfFile.keys()].filter((name) => this.files.get(name)?.held);
  }

  private hasPassed(name: string): boolean {
    const c = this.manifest.chunks[this.chunkOfFile.get(name) ?? -1];
    return c !== undefined && c.firstFrame + c.frames - 1 <= this.frame;
  }

  // A file of format 7 is then wanted as if it had never been here.
  private letGo(name: string): void {
    this.kept.delete(name);
    if (this.unpacked) this.files.delete(name);
    else this.file(name).kept = null;
  }

  private removeAwaited(name: string): void {
    const at = this.awaited.indexOf(name);
    if (at >= 0) this.awaited.splice(at, 1);
  }

  // Every quarter second: requests that hang are given up (and asked again), the status kept fresh.
  private tick(): void {
    if (this.closed) return;
    const now = this.clock.now();
    for (const [name, f] of this.files) {
      const r = f.request;
      if (!r) continue;
      const limit = r.answered ? this.options.stallTimeoutMs : this.options.firstByteTimeoutMs;
      if (now - r.lastProgress > limit) {
        r.abort.abort();
        this.failed(name, f, r, new Error(r.answered ? "the transfer stalled" : "no answer"));
      }
    }
    this.updateStatus();
    this.stopTimer = this.clock.after(250, () => this.tick());
  }

  private inFlight(): number {
    let n = 0;
    for (const f of this.files.values()) if (f.request) n++;
    return n;
  }

  // ---- knowing ----

  private linkOrNull(): Link | null {
    const bytesPerSecond = this.meter.bytesPerSecond;
    if (bytesPerSecond === null) return null;
    return { bytesPerSecond, latencySeconds: (this.meter.latencyMs ?? 0) / 1000 };
  }

  private parts(k: number) {
    const c = this.manifest.chunks[k];
    return c ? chunkFiles(c, this.tracks) : [];
  }

  private filesAhead() {
    return filesFrom(this.manifest, chunkIndexOf(this.manifest, this.frame + 1), this.tracks);
  }

  private chunkHeld(k: number): boolean {
    return this.parts(k).every((p) => this.files.get(p.name)?.held);
  }

  // The chunks from the play head on, as far as `seconds` of the wall clock at this speed.
  private lookAhead(seconds: number): Ahead[] {
    const m = this.manifest;
    const until = this.frame + seconds * this.speed * m.frames.perSecond;
    const out: Ahead[] = [];
    for (const { chunk: c, files } of this.filesAhead()) {
      if (c.firstFrame > until) break;
      const missing = files.filter((p) => !this.files.get(p.name)?.held);
      out.push({
        firstFrame: c.firstFrame,
        frames: c.frames,
        bytes: files.reduce((n, p) => n + p.bytes, 0),
        missing: missing.reduce((n, p) => n + p.bytes, 0),
      });
    }
    return out;
  }

  private waitFor(ahead: readonly Ahead[]): number {
    const link = this.linkOrNull();
    if (!link) return 0;
    return waitNeeded(ahead, this.frame, this.manifest.frames.perSecond, this.speed, link);
  }

  // The last frame held in a row from the play head on.
  private heldUntil(): number {
    const m = this.manifest;
    let end = this.frame;
    for (let k = chunkIndexOf(m, this.frame + 1); k < m.chunks.length && this.chunkHeld(k); k++) {
      const c = m.chunks[k];
      if (c) end = c.firstFrame + c.frames - 1;
    }
    return end;
  }

  private heldBytes(withRequests: boolean): number {
    let bytes = 0;
    for (const { files } of this.filesAhead())
      for (const p of files) {
        const f = this.files.get(p.name);
        if (f?.held || (withRequests && f?.request)) bytes += p.held;
      }
    return bytes;
  }

  private bytesInMemory(): number {
    return [...this.kept].reduce((n, name) => n + (this.file(name).kept?.bytes.length ?? 0), 0);
  }

  private ranges(): [number, number][] {
    const out: [number, number][] = [];
    this.manifest.chunks.forEach((c, k) => {
      if (!this.chunkHeld(k)) return;
      const last = out.at(-1);
      const end = c.firstFrame + c.frames - 1;
      if (last && last[1] + 1 >= c.firstFrame) last[1] = end;
      else out.push([c.firstFrame, end]);
    });
    return out;
  }

  // Holds playback when it runs low, and lets it go on when enough is held.
  private nextPhase(aheadWall: number, atEnd: boolean, wait: number): void {
    const o = this.options;
    if (this.phase === "playing") {
      if (!atEnd && !this.paused && aheadWall < o.lowSeconds) {
        this.phase = "buffering";
        this.rebuffers++;
      }
      return;
    }
    if (atEnd || aheadWall >= this.resumeMark(wait) || this.budgetFull()) this.phase = "playing";
  }

  // Wall seconds held ahead at which held playback goes on: enough that, at the
  // measured link speed (with a margin), the stretch ahead arrives in time.
  private resumeMark(wait: number): number {
    const o = this.options;
    return Math.min(o.horizonSeconds, Math.max(o.resumeSeconds, wait * WAIT_MARGIN + o.lowSeconds));
  }

  // Nothing more may be held (the mark cannot be reached within the budget).
  private budgetFull(): boolean {
    return this.heldBytes(false) >= this.budget * 0.9;
  }

  private stateOf(tooSlow: boolean): BufferState {
    const needed = [
      ...this.awaited,
      ...this.parts(chunkIndexOf(this.manifest, this.frame + 1)).map((p) => p.name),
    ];
    const failing = needed.some((n) => (this.files.get(n)?.failures ?? 0) > 0);
    if (failing && !this.network.online()) return "offline";
    if (failing) return "retrying";
    if (this.phase !== "playing") return this.phase;
    return tooSlow ? "too-slow" : "playing";
  }

  private updateStatus(): void {
    if (this.closed) return;
    const now = this.measure();
    this.nextPhase(now.aheadSeconds / this.speed, now.atEnd, now.wait);
    this.status.set(this.describe(now));
  }

  // Where playback stands against what is held.
  private measure(): { aheadSeconds: number; atEnd: boolean; look: Ahead[]; wait: number } {
    const until = this.heldUntil();
    const look = this.lookAhead(this.options.horizonSeconds);
    return {
      aheadSeconds: Math.max(0, until - this.frame) / this.manifest.frames.perSecond,
      atEnd: until >= this.manifest.frames.last,
      look,
      wait: this.waitFor(look),
    };
  }

  private describe({
    aheadSeconds,
    atEnd,
    look,
  }: ReturnType<PlaybackBuffer["measure"]>): BufferStatus {
    const fps = this.manifest.frames.perSecond;
    const link = this.linkOrNull();
    const need = needRate(this.lookAhead(NEED_WINDOW_SECONDS), fps, this.speed);
    const heavy = heaviest(look, fps);
    const holding = this.phase !== "playing" && !atEnd;
    return {
      state: this.stateOf(link !== null && need > link.bytesPerSecond),
      holding,
      speed: this.speed,
      paused: this.paused,
      visible: this.visible,
      aheadSeconds: round(aheadSeconds, 1),
      ranges: this.ranges(),
      throughputMbit: link ? round(mbit(link.bytesPerSecond)) : null,
      latencyMs: this.meter.latencyMs === null ? null : Math.round(this.meter.latencyMs),
      needMbit: round(mbit(need)),
      heaviest: heavy ? { frame: heavy.firstFrame, mbit: round(mbit(heavy.bytesPerSecond)) } : null,
      sustainableSpeed: link ? sustainableSpeed(look, fps, link.bytesPerSecond) : null,
      waitSeconds: holding && link ? round(this.waitToResume(look, aheadSeconds, link), 0) : null,
      inFlight: this.inFlight(),
      bytesDownloaded: this.meter.total,
      bytesHeld: this.heldBytes(false),
      bytesInMemory: this.bytesInMemory(),
      budgetBytes: this.budget,
      rebuffers: this.rebuffers,
      retries: this.retries,
      lastError: this.lastError,
    };
  }

  // Seconds until playback goes on: the missing bytes up to the mark, at the link's speed.
  private waitToResume(look: readonly Ahead[], aheadSeconds: number, link: Link): number {
    const fps = this.manifest.frames.perSecond;
    const mark = this.resumeMark(this.waitFor(look));
    if (aheadSeconds / this.speed >= mark) return 0;
    const until = this.frame + mark * this.speed * fps;
    const missing = look.filter((c) => c.firstFrame <= until);
    const bytes = missing.reduce((n, c) => n + c.missing, 0);
    const requests = missing.filter((c) => c.missing > 0).length;
    return bytes / link.bytesPerSecond + requests * link.latencySeconds;
  }
}

// An answer that says the file is not there or not allowed (asking again does not help).
function isRefusal(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}
