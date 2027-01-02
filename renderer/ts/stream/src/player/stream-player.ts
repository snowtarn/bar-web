// Plays a recording into a render interface block in an ordinary ArrayBuffer:
// the renderer reads the block with its own reader, as if an engine wrote it.
// The decoding happens in a worker (decoder-host.ts); this side, on the page's
// thread, owns the one block, keeps the clock, writes each frame into the block
// when its time comes (block-writer.ts, from the frame's packet, which it then
// gives back to the worker to be filled again), and answers the renderer's
// requests as the engine side would: playback (speed, pause), the view of an
// ally team and a unit's details (on-request.ts, from the recording,
// asked of the decoder only once the renderer wants them). When the decoder moves to the map's
// full heights (after the coarse ones of the first picture), the block takes them at once, with
// the ground's changes up to the frame drawn, and the frames waiting take their changes over
// them; or, while a seek is under way, with its ground.
import type { UnitState } from "../../../scene/dist/index.js";
import { HeaderField, type Layout, PlaybackStatusWord } from "../block/block-layout.ts";
import { BlockWriter } from "../block/block-writer.ts";
import { TerrainWriter } from "../block/terrain-writer.ts";
import type { DecodedFrame, HeightsSwap, Seeked, TrackCatchUp } from "../decode/decoder.ts";
import { packetBytes, unpackFrame } from "../decode/frame-packet.ts";
import type { UnitsAt } from "../decode/units-before.ts";
import type { Wait } from "../decode/wait-log.ts";
import { type BufferStatus, statusDiffers, Watched } from "../fetch/buffer-status.ts";
import type { Transfer } from "../fetch/throughput.ts";
import type { Manifest, Track } from "../format/manifest.ts";
import type { DetailsFrame } from "../tracks/details-track.ts";
import { DetailsAnswer, type TrackAnswer, ViewAnswer } from "../tracks/on-request.ts";
import type { ViewFrame } from "../tracks/view-track.ts";
import type {
  DecoderReport,
  FromDecoder,
  OpenOptions,
  Port,
  ToDecoder,
  WorkerLog,
} from "../worker/protocol.ts";
import { DecodePace } from "./decode-pace.ts";

const MAX_FRAMES_PER_TICK = 600; // a slow tick catches up at most this far
const AHEAD_SECONDS = 2; // of game time decoded ahead (the decoder also bounds it by bytes)
const MIN_AHEAD_FRAMES = 45;
const KEPT_WAITS = 1000; // the decoder's latest waits, for a debug log or a measurement
const WANT_STEP = 8; // frames: the decoder is told again when the wanted frame moved on this far

function catchUpWith<F extends { frame: number }>(
  answer: TrackAnswer<F>,
  pending: Map<number, F>,
  c: TrackCatchUp<F>,
  applied: number,
): void {
  answer.reset(c.start, applied);
  for (const f of c.frames) {
    if (f.frame <= applied) answer.apply(f);
    else pending.set(f.frame, f);
  }
}

export interface PlayerStats {
  framesApplied: number;
  bytesApplied: number;
  stalls: number; // ticks that had to wait for frames
  seeks: number;
  maxTickMs: number; // the longest tick (copying frames, answering requests)
  ticksOver16Ms: number;
  queued: number; // frames received and not drawn yet
  queuedBytes: number;
  decoder: DecoderReport | null;
}

// What the player is doing and waiting for, read-only, for a debug log.
export interface PlayerStatus {
  frame: number;
  lastFrame: number;
  speed: number;
  playingAt: number; // the speed played at: below `speed` when the decoder cannot keep up
  paused: boolean;
  seeking: boolean;
  waitingFor: "seek" | "frames" | null; // a seek's result; the next frame from the decoder
  waitingMs: number | null; // for how long
  queued: number;
  queuedBytes: number;
  stalls: number;
  seeks: number;
  msSinceTick: number | null; // the page last ticked the player this long ago
  msSinceWorker: number | null; // the worker last sent a message this long ago
  decoder: DecoderReport | null;
  buffer: BufferStatus | null; // the playback buffer's status
}

export class StreamPlayer {
  readonly manifest: Manifest;
  readonly buffer: ArrayBuffer;
  readonly layout: Layout;
  readonly stats: PlayerStats = {
    framesApplied: 0,
    bytesApplied: 0,
    stalls: 0,
    seeks: 0,
    maxTickMs: 0,
    ticksOver16Ms: 0,
    queued: 0,
    queuedBytes: 0,
    decoder: null,
  };
  private asked = 1; // the speed asked for (speed)
  paused = false;
  // The speed the clock runs at: `speed`, or less when this device's
  // decoder cannot keep up (decode-pace.ts); published as the status's speed factor.
  playingAt = 1;
  private readonly pace = new DecodePace();
  // The playback buffer's status (from the worker), with listeners; null before the first.
  readonly connection = new Watched<BufferStatus | null>(null, (a, b) =>
    a === null || b === null ? a !== b : statusDiffers(a, b),
  );
  readonly view: ViewAnswer;
  readonly details: DetailsAnswer;
  private readonly port: Port<FromDecoder, ToDecoder>;
  private readonly writer: BlockWriter;
  private readonly terrain: TerrainWriter;
  private released: ArrayBuffer[] = []; // packets written, to give back
  private before: UnitsAt[] = []; // the latest seek's
  private heightsAtSeek: Uint32Array | null = null; // taken with the next seek's ground
  private readonly u32: Uint32Array;
  private readonly f32: Float32Array;
  private queue: DecodedFrame[] = [];
  private readonly pending: { view: Map<number, ViewFrame>; details: Map<number, DetailsFrame> } = {
    view: new Map(),
    details: new Map(),
  };
  private readonly tracks = new Set<Track>();
  private applied: number;
  private clockFrame: number;
  private clockNow = 0;
  private seekId = 0;
  private seeking: { id: number; done: () => void; fail: (e: Error) => void } | null = null;
  private playbackSequence = 0;
  private statusSequence = 0;
  // The seek epoch: one more at every seek (and so at the start),
  // and the publish count its first frame had.
  private epoch = 0;
  private epochPublish = 0;
  private error: Error | null = null;
  private askedUpTo = -1; // the last frame asked of the decoder, to ask again only when it moved on
  private waitingSince: { what: "seek" | "frames"; at: number } | null = null;
  private lastTickAt: number | null = null;
  private lastWorkerAt: number | null = null;
  private logListener: ((log: WorkerLog) => void) | null = null;
  private logBacklog: WorkerLog[] = [];
  private waits: Wait[] = [];
  private told = { speed: 1, paused: false }; // the playback last told to the worker

  private constructor(
    port: Port<FromDecoder, ToDecoder>,
    opened: Extract<FromDecoder, { type: "opened" }>["opened"],
  ) {
    this.port = port;
    this.manifest = opened.manifest;
    this.writer = new BlockWriter(opened.base, opened.blockBytes);
    this.buffer = this.writer.buffer;
    this.u32 = this.writer.u32;
    this.f32 = new Float32Array(this.buffer);
    this.layout = this.writer.layout;
    this.terrain = new TerrainWriter(this.u32, this.layout);
    this.view = new ViewAnswer(this.buffer, this.layout, opened.manifest.allyTeams);
    this.details = new DetailsAnswer(this.buffer, this.layout);
    this.applied = opened.manifest.frames.first - 1;
    this.clockFrame = this.applied;
    port.onmessage = (m) => {
      try {
        this.receive(m);
      } catch (error) {
        this.fail(error as Error); // what came does not fit the block
      }
    };
  }

  /** The speed asked for. */
  get speed(): number {
    return this.asked;
  }

  set speed(speed: number) {
    this.asked = speed;
    this.paceSpeed();
  }

  // Opens the recording at `recording` (a URL the decoder fetches from).
  static open(
    port: Port<FromDecoder, ToDecoder>,
    recording: string,
    options: OpenOptions = {},
  ): Promise<StreamPlayer> {
    return new Promise((resolve, reject) => {
      port.onmessage = (m) => {
        if (m.type === "opened") resolve(new StreamPlayer(port, m.opened));
        else if (m.type === "error") reject(new Error(m.message));
      };
      port.post({ type: "open", recording, options }, options.files ? [options.files] : []);
    });
  }

  // The last frame published (first frame - 1 before any).
  get frame(): number {
    return this.applied;
  }

  get lastFrame(): number {
    return this.manifest.frames.last;
  }

  get isSeeking(): boolean {
    return this.seeking !== null;
  }

  // The worker's errors and warnings; those from before the listener was set come first.
  set onWorkerLog(listener: ((log: WorkerLog) => void) | null) {
    this.logListener = listener;
    for (const log of this.logBacklog.splice(0)) listener?.(log);
  }

  // What the player does and waits for at `now` (the page's clock), without changing anything.
  status(now: number): PlayerStatus {
    const since = (at: number | null) => (at === null ? null : Math.round(now - at));
    const waiting = this.seeking
      ? { what: "seek" as const, at: this.waitingSince?.at ?? now }
      : this.waitingSince;
    return {
      frame: this.applied,
      lastFrame: this.lastFrame,
      speed: this.speed,
      playingAt: this.playingAt,
      paused: this.paused,
      seeking: this.seeking !== null,
      waitingFor: waiting?.what ?? null,
      waitingMs: since(waiting?.at ?? null),
      queued: this.stats.queued,
      queuedBytes: this.stats.queuedBytes,
      stalls: this.stats.stalls,
      seeks: this.stats.seeks,
      msSinceTick: since(this.lastTickAt),
      msSinceWorker: since(this.lastWorkerAt),
      decoder: this.stats.decoder,
      buffer: this.connection.value,
    };
  }

  // What the decoder waited for lately (the newest last), as it reported it.
  get recentWaits(): readonly Wait[] {
    return this.waits;
  }

  private keepWaits(waits: Wait[]): void {
    if (waits.length === 0) return;
    this.waits = [...this.waits, ...waits].slice(-KEPT_WAITS);
  }

  // The units near the water in the frames before the latest seek's, given once.
  takeUnitsBefore(): UnitsAt[] {
    const { before } = this;
    this.before = [];
    return before;
  }

  // Publishes the first frame and starts the clock.
  start(now: number): Promise<void> {
    return this.seek(this.manifest.frames.first, now);
  }

  // Shows `frame` (decoded from the start of its chunk) and continues from there.
  seek(frame: number, now: number): Promise<void> {
    if (this.seeking) this.seeking.fail(new Error("another seek came"));
    const id = ++this.seekId;
    this.stats.seeks++;
    this.askedUpTo = -1;
    this.dropQueue();
    this.pending.view.clear();
    this.pending.details.clear();
    this.waitingSince = { what: "seek", at: now };
    return new Promise((resolve, reject) => {
      this.seeking = {
        id,
        done: () => {
          this.waitingSince = null;
          this.clockFrame = this.applied;
          this.clockNow = now;
          resolve();
        },
        fail: reject,
      };
      this.port.post({ type: "seek", id, frame });
    });
  }

  setPlayback(speed: number, paused: boolean, now: number): void {
    this.rebase(now);
    this.paused = paused;
    this.speed = speed;
    this.tellPlayback();
  }

  // The page is shown or hidden: a hidden page fetches nothing ahead.
  setVisible(visible: boolean): void {
    this.port.post({ type: "visible", visible });
  }

  // The first picture is drawn: fetching ahead may start (until then it would
  // compete with what the picture needs).
  firstPictureDrawn(): void {
    this.port.post({ type: "drawn" });
  }

  // The page's own requests for the recording's files (its early fetches: the
  // start file, the first chunk), which tell the playback buffer the link's speed.
  reportTransfers(transfers: Transfer[]): void {
    this.port.post({ type: "transfers", transfers });
  }

  // Playback is held while the buffer rebuilds what it holds ahead (not while the viewer paused).
  private get holding(): boolean {
    return !this.paused && this.connection.value?.holding === true;
  }

  private tellPlayback(): void {
    if (this.told.speed === this.speed && this.told.paused === this.paused) return;
    this.told = { speed: this.speed, paused: this.paused };
    this.port.post({ type: "playback", speed: this.speed, paused: this.paused });
  }

  // Publishes every frame that is due at `now` and received; answers the
  // renderer's requests; asks for more frames. Returns the frames published.
  tick(now: number): number {
    if (this.error) throw this.error;
    const started = performance.now();
    this.lastTickAt = now;
    this.readPlayback(now);
    let published = 0;
    if (this.holding) this.holdClock(now);
    else if (!this.paused && !this.seeking) published = this.publishDue(now);
    this.readRequests();
    this.writeStatus();
    this.giveBack();
    this.askForFrames();
    const ms = performance.now() - started;
    this.stats.maxTickMs = Math.max(this.stats.maxTickMs, ms);
    if (ms > 16) this.stats.ticksOver16Ms++;
    return published;
  }

  close(): void {
    this.port.close();
  }

  // The clock stays where playback is while it is held.
  private holdClock(now: number): void {
    this.clockFrame = this.applied;
    this.clockNow = now;
  }

  private publishDue(now: number): number {
    const due = Math.min(
      this.clockFrame +
        ((now - this.clockNow) / 1000) * this.manifest.frames.perSecond * this.playingAt,
      this.lastFrame,
    );
    let n = 0;
    while (this.applied + 1 <= due && n < MAX_FRAMES_PER_TICK) {
      const next = this.queue[0];
      if (!next || next.frame !== this.applied + 1) {
        this.stats.stalls++;
        this.pace.stalled(now);
        this.waitingSince ??= { what: "frames", at: now };
        this.clockFrame = this.applied; // wait for the frame, then go on from here
        this.clockNow = now;
        break;
      }
      this.queue.shift();
      this.publish(next);
      n++;
    }
    return n;
  }

  // Gives the written frames' buffers back to the decoder, to be filled again.
  private giveBack(): void {
    if (this.released.length === 0) return;
    const buffers = this.released;
    this.released = [];
    this.port.post({ type: "release", buffers }, buffers);
  }

  private dropQueue(): void {
    for (const f of this.queue) this.released.push(f.packet);
    this.queue = [];
  }

  // Writes a packet's frame (and its table changes) into the block.
  private write(packet: ArrayBuffer, state: boolean): number {
    const { frame, tables } = unpackFrame(packet);
    if (tables.length > 0) this.writer.applyTables(tables);
    if (state) this.writer.publishState(frame);
    else this.writer.publish(frame);
    const bytes = packetBytes(packet);
    this.released.push(packet);
    return bytes;
  }

  private publish(f: DecodedFrame): void {
    this.waitingSince = null;
    if (f.terrain) this.terrain.write(f.terrain);
    this.stats.bytesApplied += this.write(f.packet, false);
    this.stats.framesApplied++;
    this.stats.queued--;
    this.stats.queuedBytes -= f.bytes;
    this.applied = f.frame;
    const view = f.view ?? this.pending.view.get(f.frame);
    if (view) this.view.apply(view);
    const details = f.details ?? this.pending.details.get(f.frame);
    if (details) this.details.apply(details);
    this.pending.view.delete(f.frame);
    this.pending.details.delete(f.frame);
  }

  private askForFrames(): void {
    const fps = this.manifest.frames.perSecond;
    const ahead = Math.max(MIN_AHEAD_FRAMES, Math.ceil(this.speed * fps * AHEAD_SECONDS));
    if (this.seeking) return;
    const upTo = this.applied + ahead;
    if (
      upTo - this.askedUpTo < Math.min(WANT_STEP, Math.max(1, ahead >> 3)) &&
      upTo >= this.askedUpTo
    )
      return;
    this.askedUpTo = upTo;
    this.port.post({ type: "want", applied: this.applied, upTo });
  }

  private receive(m: FromDecoder): void {
    this.lastWorkerAt = performance.now();
    if (m.type === "log") {
      const { type: _, ...log } = m;
      if (this.logListener) this.logListener(log);
      else if (this.logBacklog.length < 50) this.logBacklog.push(log);
    } else if (m.type === "frames") {
      if (m.seek !== this.seekId || this.seeking) {
        for (const f of m.frames) this.released.push(f.packet); // frames of before a seek
        return;
      }
      for (const f of m.frames) {
        this.queue.push(f);
        this.stats.queued++;
        this.stats.queuedBytes += f.bytes;
      }
    } else if (m.type === "seeked") {
      if (m.id === this.seeking?.id) this.seeked(m.seeked);
    } else if (m.type === "track") {
      if (m.seek === this.seekId && !this.seeking) this.trackArrived(m.track, m.catchUp);
    } else if (m.type === "heights") {
      this.heightsArrived(m.seek, m.swap);
    } else if (m.type === "buffer") {
      this.connection.set(m.status);
    } else if (m.type === "stats") {
      this.stats.decoder = m.stats;
      this.rebase(performance.now());
      this.pace.report(m.stats);
      this.paceSpeed();
      this.keepWaits(m.stats.waits);
    } else if (m.type === "error") {
      this.fail(new Error(m.message));
    }
  }

  // Thrown at the next tick, and by a seek under way.
  private fail(error: Error): void {
    this.error ??= error;
    this.seeking?.fail(error);
  }

  // The seek's state: what the block held of the time before goes (projectiles,
  // features, tables as at the start), then everything live at the target, the
  // first frame of a new epoch (said in the status before the frame is published).
  private seeked(s: Seeked): void {
    this.beginEpoch(s.frame);
    this.writer.resetDynamic(s.frame);
    this.writer.resetTables();
    if (this.heightsAtSeek) this.terrain.rebase(this.heightsAtSeek, s.terrain);
    else this.terrain.reset(s.terrain);
    this.heightsAtSeek = null;
    this.write(s.packet, true);
    this.before = s.before;
    this.applied = s.frame;
    this.dropQueue();
    this.stats.queued = 0;
    this.stats.queuedBytes = 0;
    if (s.view) this.catchUp("view", s.view);
    if (s.details) this.catchUp("details", s.details);
    const seeking = this.seeking;
    this.seeking = null;
    seeking?.done();
  }

  // The decoder moved to the full heights: the block takes them with the ground at swap.frame
  // and the changes of the frames drawn since; the frames waiting were decoded over the coarse
  // heights and take their changes over the full ones. While a seek is under way, they come
  // with its ground (decoded over them).
  private heightsArrived(seek: number, swap: HeightsSwap): void {
    if (seek !== this.seekId || this.seeking) {
      this.heightsAtSeek = swap.heights;
      return;
    }
    this.terrain.rebase(swap.heights, swap.ground);
    const changes = new Map(swap.frames.map((f) => [f.frame, f]));
    for (let f = swap.frame + 1; f <= this.applied; f++) {
      const frame = changes.get(f);
      if (frame) this.terrain.write(frame);
    }
    for (const f of this.queue) f.terrain = changes.get(f.frame);
  }

  private trackArrived(track: Track, catchUp: TrackCatchUp<ViewFrame | DetailsFrame> | null): void {
    if (catchUp) this.catchUp(track, catchUp);
  }

  // A track's state from its chunk's start: applied up to the frame drawn, the rest kept for later.
  private catchUp(track: Track, c: TrackCatchUp<ViewFrame | DetailsFrame>): void {
    if (track === "view")
      catchUpWith(this.view, this.pending.view, c as TrackCatchUp<ViewFrame>, this.applied);
    else
      catchUpWith(
        this.details,
        this.pending.details,
        c as TrackCatchUp<DetailsFrame>,
        this.applied,
      );
  }

  // The renderer's view, details and orders requests; a track is asked for the first time it is needed.
  private readRequests(): void {
    if (this.view.readRequest(this.applied) && this.view.shown >= 0) this.needTrack("view");
    if (this.details.readRequest(this.applied) && this.details.asked !== 0xffffffff)
      this.needTrack("details");
    if (this.details.orders.readRequest(this.applied) && this.details.orders.asking)
      this.needTrack("details");
  }

  /** The paralysed units at the frame drawn: the same array until one changes. They are in the
   * details track, which is read from the first call on. */
  unitStates(): UnitState[] {
    this.needTrack("details");
    return this.details.reports.states();
  }

  // Whether the frames come with their Sound events (read only while they are wanted).
  wantSound(on: boolean): void {
    if (on) this.needTrack("sound");
    else if (this.tracks.delete("sound")) this.port.post({ type: "untrack", track: "sound" });
  }

  private needTrack(track: Track): void {
    if (this.tracks.has(track)) return;
    this.tracks.add(track);
    this.port.post({ type: "track", track, from: this.applied });
  }

  // The renderer's playback request (speed, pause), as the engine side reads it.
  private readPlayback(now: number): void {
    const at = (this.u32[HeaderField.playbackInOffset / 4] ?? 0) / 4;
    if (at === 0) return;
    const sequence = this.u32[at] as number;
    if (sequence === this.playbackSequence || (sequence & 1) !== 0) return;
    this.playbackSequence = sequence;
    const speed = this.f32[at + 1] as number;
    this.rebase(now);
    this.paused = this.u32[at + 2] === 1;
    if (speed > 0) this.speed = speed;
    this.tellPlayback();
  }

  // Moves the clock's anchor to now, so a change of speed applies from now on.
  private rebase(now: number): void {
    if (!this.paused && !this.seeking) {
      this.clockFrame +=
        ((now - this.clockNow) / 1000) * this.manifest.frames.perSecond * this.playingAt;
      this.clockFrame = Math.min(this.clockFrame, this.applied + 1);
    }
    this.clockNow = now;
  }

  // The speed played at from now on (after a rebase): as asked, at most what the decoder keeps up with.
  private paceSpeed(): void {
    this.playingAt = this.pace.speedFor(this.speed, this.manifest.frames.perSecond);
  }

  // Time does not follow on: the next frame published (at `frame`) begins an epoch.
  private beginEpoch(frame: number): void {
    this.epoch++;
    this.epochPublish = this.writer.publishCount + 1;
    this.writer.epoch = this.epoch;
    this.writeStatus(frame);
  }

  // The playback status: frame, speed, pause and the epoch, as the engine side writes it.
  private writeStatus(frame = this.applied): void {
    const at = (this.u32[HeaderField.playbackStatusOffset / 4] ?? 0) / 4;
    if (at === 0) return;
    const W = PlaybackStatusWord;
    this.u32[at + W.sequence] = ++this.statusSequence * 2 + 1;
    this.u32[at + W.frame] = frame >>> 0;
    this.f32[at + W.speedFactor] = this.paused || this.holding ? 0 : this.playingAt;
    this.f32[at + W.wantedSpeed] = this.speed;
    this.u32[at + W.paused] = this.paused ? 1 : 0;
    this.u32[at + W.requestSequence] = this.playbackSequence;
    this.u32[at + W.epoch] = this.epoch;
    this.u32[at + W.epochPublish] = this.epochPublish;
    this.u32[at + W.sequence] = this.statusSequence * 2 + 2;
  }
}
