// The engine side of a recorded stream, without an engine: decodes a
// recording frame by frame into the render interface's records (chunk.ts, the
// stored format's adapter) and packs each frame into a transferable buffer
// (frame-packet.ts) that the page writes into its block (block-writer.ts); it
// holds no block itself. Runs in a worker in the page (decoder-host.ts),
// in-process in tools and tests. A chunk is read from its source as its
// segments are needed (one second of frames), never whole; what is fetched
// ahead is the source's business (the playback buffer). A seek decodes from its chunk's start and sends
// one frame that holds everything live at the target (not a copy of a block).
// The terrain track comes with every frame that changes the ground, and a
// seek gives the ground at its target (the tiles that differ from the base heights).
// A recording with height files (heights.ts) starts on the coarse file's heights; once the
// full file arrived (asked for after the first picture), the decoder moves to it and gives the
// page the full heights with the ground at a frame the page drew and the ground's changes in the
// frames decoded since, over them (a heights swap).

import { HeaderField } from "../block/block-layout.ts";
import type { Patch, TableChange } from "../block/block-writer.ts";
import type { Source } from "../fetch/source.ts";
import { baseHeights, withHeights } from "../format/base-heights.ts";
import {
  ChunkReader,
  ChunkSplitter,
  LEAD_IN_FRAMES,
  parseChunkHeader,
  type RegionWrite,
  type StreamFrame,
} from "../format/chunk.ts";
import { type DefNames, decodeHeader } from "../format/header.ts";
import { decodeHeightGrid, mapHeights } from "../format/heights.ts";
import { checkManifest, chunkIndexOf, type Manifest, type Track } from "../format/manifest.ts";
import { type DetailsFrame, DetailsState, detailsChunkReader } from "../tracks/details-track.ts";
import { type SoundFrame, soundChunkReader, withSoundEvents } from "../tracks/sound-track.ts";
import {
  type TerrainBase,
  type TerrainFrame,
  terrainChunkReader,
} from "../tracks/terrain-track.ts";
import type { TrackReader } from "../tracks/track-file.ts";
import { type ViewFrame, ViewState, viewChunkReader } from "../tracks/view-track.ts";
import { ArrayPool } from "./array-pool.ts";
import { FrameArena } from "./frame-arena.ts";
import { packetWords, packFrame } from "./frame-packet.ts";
import { FramePool } from "./frame-pool.ts";
import { WaitLog } from "./wait-log.ts";

const PROJECTILE_LIVE = 1; // flags, word 15 of a projectile record

// One decoded frame, as sent to the page.
export interface DecodedFrame {
  frame: number;
  packet: ArrayBuffer; // frame-packet.ts; given back to the decoder once written
  bytes: number; // of the packet in use
  view?: ViewFrame;
  details?: DetailsFrame;
  terrain?: TerrainFrame; // the heightmap's rectangles rewritten in the frame, if any
}

// A track's state from a chunk's start and its frames up to some frame.
export interface TrackCatchUp<F> {
  start: F; // the state at the chunk's start, as changes from nothing
  frames: F[];
}

export interface Opened {
  manifest: Manifest;
  blockBytes: number;
  base: Patch[]; // the block before the first frame
  defNames: DefNames[];
}

export interface Seeked {
  frame: number; // the frame now published
  packet: ArrayBuffer; // everything live at `frame`, and every table change up to it
  view?: TrackCatchUp<ViewFrame>;
  details?: TrackCatchUp<DetailsFrame>;
  terrain: TerrainFrame; // the ground at `frame`: the tiles that differ from the base heights
}

// The decoder's move from the coarse heights to the full ones (float32 bits): the ground at
// `frame` over them, and the ground's changes in every frame decoded after it, over them.
export interface HeightsSwap {
  frame: number;
  heights: Uint32Array;
  ground: TerrainFrame;
  frames: TerrainFrame[]; // those that change the ground
}

interface DecoderStats {
  requests: number;
  bytesRead: number; // decoded bytes read from the source
  framesDecoded: number;
  decodeMs: number; // inside next(), waits for the source included
  waitMs: number; // of decodeMs, waiting for the source (the rest is the decoder's work)
}

interface OpenChunk {
  index: number;
  reader: ChunkReader;
  splitter: ChunkSplitter;
  body: AsyncIterator<Uint8Array>;
}

// A height file's heights at every vertex of the map.
function heightsFrom(bytes: Uint8Array): Float32Array {
  return mapHeights(decodeHeightGrid(bytes));
}

// Heights of a map of `like`'s size as the terrain track's base.
function terrainBaseFrom(heights: Float32Array, like: TerrainBase): TerrainBase {
  if (heights.length !== like.width * like.height)
    throw new Error(`${heights.length} heights for a heightmap of ${like.width} x ${like.height}`);
  return { heights: new Uint32Array(heights.buffer), width: like.width, height: like.height };
}

// The block's maxUnits, from its header's patch.
function maxUnitsOf(base: Patch[]): number {
  const header = base.find((p) => p.offset === 0);
  if (!header || header.bytes.length < HeaderField.maxUnits + 4) return 0;
  return new DataView(header.bytes.buffer, header.bytes.byteOffset).getUint32(
    HeaderField.maxUnits,
    true,
  );
}

type TrackFrame = ViewFrame | DetailsFrame | SoundFrame | TerrainFrame;
type StateTrack = "view" | "details"; // the tracks with a state that a page catches up with

// A chunk's track file: its bytes, read frame by frame as they are asked for
// (in order; asking for an earlier frame reads the file again from its start).
// A terrain file is read over the decoder's heights of the moment: after a heights swap, again
// from its start.
class TrackFile {
  private readonly track: Track;
  private readonly bytes: Uint8Array;
  private readonly terrain: () => TerrainBase | null;
  private openedOver: TerrainBase | null = null; // the heights the terrain reader reads over
  private reader: TrackReader<TrackFrame>;
  private at: number; // the frame the reader gives next

  constructor(track: Track, bytes: Uint8Array, terrain: () => TerrainBase | null) {
    this.track = track;
    this.bytes = bytes;
    this.terrain = terrain;
    this.reader = this.open();
    this.at = this.reader.firstFrame;
  }

  get firstFrame(): number {
    return this.reader.firstFrame;
  }

  get count(): number {
    return this.reader.count;
  }

  start(): TrackFrame {
    return this.open().start;
  }

  frame(frame: number): TrackFrame {
    if (frame < this.at || this.stale()) {
      this.reader = this.open();
      this.at = this.reader.firstFrame;
    }
    let out = this.reader.next();
    for (this.at++; this.at <= frame; this.at++) out = this.reader.next();
    return out;
  }

  // The ground at `frame` (a frame of this file's chunk): the tiles that differ from the base.
  ground(frame: number): TerrainFrame {
    const reader = terrainChunkReader(this.bytes, this.terrain() as TerrainBase);
    for (let f = reader.firstFrame; f <= frame && f < reader.firstFrame + reader.count; f++)
      reader.next();
    return reader.state.tiles(frame);
  }

  // A terrain reader opened over other heights than the decoder's now.
  private stale(): boolean {
    return this.track === "terrain" && this.openedOver !== this.terrain();
  }

  private open(): TrackReader<TrackFrame> {
    if (this.track === "view") return viewChunkReader(this.bytes);
    if (this.track === "details") return detailsChunkReader(this.bytes);
    if (this.track === "terrain") {
      this.openedOver = this.terrain();
      if (!this.openedOver) throw new Error("a terrain track without the map's heights");
      return terrainChunkReader(this.bytes, this.openedOver);
    }
    return soundChunkReader(this.bytes);
  }
}

// What is live while a seek decodes from its chunk's start to its target.
class LiveState {
  last: StreamFrame | null = null;
  readonly projectiles = new Map<number, Uint32Array>();
  readonly features = new Map<number, Uint32Array>();
  readonly regions = new Map<number, RegionWrite>();
  private events: Uint32Array[] = [];
  private featureHeader: [number, number] | null = null;
  private readonly eventWords: number;

  constructor(leadIn: Uint32Array, eventWords: number) {
    this.eventWords = eventWords;
    this.addEvents(leadIn);
  }

  apply(f: StreamFrame): void {
    this.last = f;
    for (const s of f.projectiles)
      if (((s.words[15] as number) & PROJECTILE_LIVE) !== 0)
        this.projectiles.set(s.slot, s.words.slice());
      else this.projectiles.delete(s.slot);
    for (const s of f.features) this.features.set(s.slot, s.words.slice());
    for (const r of f.regions) this.regions.set(r.region, r);
    if (f.featureHeader) this.featureHeader = f.featureHeader;
    this.addEvents(f.events);
  }

  private addEvents(events: Uint32Array): void {
    const w = this.eventWords;
    for (let e = 0; e < events.length / w; e++) this.events.push(events.slice(e * w, (e + 1) * w));
  }

  // One frame that publishes it all: the events of the frames just before.
  frame(pieces: StreamFrame["pieces"]): StreamFrame {
    const f = this.last as StreamFrame;
    const recent = this.events.filter((e) => ((e[0] as number) | 0) > f.frame - LEAD_IN_FRAMES);
    const events = new Uint32Array(recent.length * this.eventWords);
    recent.forEach((e, i) => {
      events.set(e, i * this.eventWords);
    });
    return {
      ...f,
      pieces,
      projectiles: [...this.projectiles].map(([slot, words]) => ({ slot, words })),
      events,
      featureHeader: this.featureHeader,
      features: [...this.features].map(([slot, words]) => ({ slot, words })),
      regions: [...this.regions.values()],
    };
  }
}

export class StreamDecoder {
  readonly manifest: Manifest;
  readonly stats: DecoderStats = {
    requests: 0,
    bytesRead: 0,
    framesDecoded: 0,
    decodeMs: 0,
    waitMs: 0,
  };
  readonly pool = new FramePool();
  readonly waits = new WaitLog(); // what decoding waited for
  private readonly tables = new ArrayPool(); // the chunks' per-unit tables, for the next chunk
  private readonly arena = new FrameArena(); // the words of the frame being decoded
  private readonly source: Source;
  private readonly tableChanges: TableChange[];
  private base: Patch[] | null;
  private readonly blockBytes: number;
  private readonly maxUnits: number; // the view track's flags per unit id
  private heights: TerrainBase | null; // the heights decoded over: the coarse, then the full ones
  private fullHeights: Promise<TerrainBase> | null = null; // asked for
  private fullArrived: TerrainBase | null = null;
  private readonly defNames: DefNames[];
  private chunk: OpenChunk | null = null;
  private tableAt = 0;
  private nextFrameValue: number;
  private readonly tracks = new Set<Track>();
  private readonly trackFiles = new Map<string, Promise<TrackFile>>();

  private constructor(
    source: Source,
    manifest: Manifest,
    base: Patch[],
    blockBytes: number,
    tableChanges: TableChange[],
    defNames: DefNames[],
  ) {
    this.source = source;
    this.manifest = manifest;
    this.base = base;
    this.blockBytes = blockBytes;
    this.maxUnits = maxUnitsOf(base);
    this.heights = baseHeights(base);
    this.tableChanges = tableChanges;
    this.defNames = defNames;
    this.nextFrameValue = manifest.frames.first;
  }

  // Reads the manifest, then the header and the coarse heights side by side.
  static async open(source: Source): Promise<StreamDecoder> {
    const manifest = await source.manifest();
    checkManifest(manifest);
    const coarse = manifest.heights?.coarse;
    const [headerBytes, heights] = await Promise.all([
      source.file(manifest.header.file),
      coarse ? source.file(coarse.file).then(heightsFrom) : null,
    ]);
    const header = decodeHeader(headerBytes);
    const decoder = new StreamDecoder(
      source,
      manifest,
      heights ? withHeights(header.base, heights) : header.base,
      header.blockBytes,
      header.tableChanges,
      header.defNames,
    );
    decoder.stats.requests += heights ? 3 : 2;
    return decoder;
  }

  // The terrain track's base: the heights decoded over, if the recording has the track.
  private get terrain(): TerrainBase | null {
    return this.manifest.tracks.includes("terrain") ? this.heights : null;
  }

  // Asks for the full height file (once); resolves once it arrived, at once without one.
  loadFullHeights(): Promise<void> {
    const file = this.manifest.heights?.full;
    if (!file) return Promise.resolve();
    this.fullHeights ??= this.source.file(file.file).then((bytes) => {
      this.stats.requests++;
      this.fullArrived = terrainBaseFrom(heightsFrom(bytes), this.heights as TerrainBase);
      return this.fullArrived;
    });
    return this.fullHeights.then(() => {});
  }

  // Moves to the full heights if they arrived and it has not yet, from `drawn` (a frame the page
  // drew; the frames decoded from now on are over them). Null when there is nothing to move to.
  async swapHeights(drawn: number): Promise<HeightsSwap | null> {
    const full = this.fullArrived;
    if (!full || this.heights === full) return null;
    this.heights = full;
    const frame = Math.max(
      this.manifest.frames.first - 1,
      Math.min(drawn, this.nextFrameValue - 1),
    );
    const frames: TerrainFrame[] = [];
    for (let f = frame + 1; f < this.nextFrameValue && this.terrain; f++) {
      const changes = (await this.trackFrame("terrain", f)) as TerrainFrame | undefined;
      if (changes && changes.patches.length > 0) frames.push(changes);
    }
    return { frame, heights: full.heights.slice(), ground: await this.ground(frame), frames };
  }

  // The block before the first frame, for the page (given once: the decoder keeps none of it).
  opened(): Opened {
    const base = this.base ?? [];
    this.base = null;
    return { manifest: this.manifest, blockBytes: this.blockBytes, base, defNames: this.defNames };
  }

  // The next frame to decode.
  get nextFrame(): number {
    return this.nextFrameValue;
  }

  get done(): boolean {
    return this.nextFrameValue > this.manifest.frames.last;
  }

  // Starts carrying a track; returns its state from the start of the chunk
  // holding `fromFrame` up to the last frame decoded (the sound track has no
  // state: its events come in the frames decoded from now on).
  async addTrack<F extends ViewFrame | DetailsFrame>(
    track: Track,
    fromFrame: number,
  ): Promise<TrackCatchUp<F> | null> {
    if (!this.manifest.tracks.includes(track)) return null;
    this.tracks.add(track);
    if (track === "sound") return null;
    return (await this.catchUp(
      track as StateTrack,
      fromFrame,
      this.nextFrameValue - 1,
    )) as TrackCatchUp<F> | null;
  }

  removeTrack(track: Track): void {
    this.tracks.delete(track);
  }

  // Decodes the next frame (null at the end of the recording).
  async next(): Promise<DecodedFrame | null> {
    if (this.done) return null;
    const started = performance.now();
    const frame = this.nextFrameValue;
    const s = await this.decodeFrame(frame);
    if (this.tracks.has("sound")) await this.addSounds(s);
    const packet = this.pack(s, this.dueTables(frame));
    this.nextFrameValue = frame + 1;
    const out: DecodedFrame = { frame, packet: packet.buffer, bytes: packet.bytes };
    if (this.tracks.has("view")) out.view = (await this.trackFrame("view", frame)) as ViewFrame;
    if (this.tracks.has("details"))
      out.details = (await this.trackFrame("details", frame)) as DetailsFrame;
    const terrain = this.terrain && ((await this.trackFrame("terrain", frame)) as TerrainFrame);
    if (terrain && terrain.patches.length > 0) out.terrain = terrain;
    this.stats.decodeMs += performance.now() - started;
    return out;
  }

  // Decodes from the start of the chunk holding `target` up to it and gives one
  // frame with everything live then, with every table change up to it.
  async seek(target: number): Promise<Seeked> {
    const m = this.manifest;
    const frame = Math.max(m.frames.first, Math.min(target, m.frames.last));
    const index = chunkIndexOf(m, frame);
    this.closeChunk();
    await this.openChunk(index);
    this.nextFrameValue = m.chunks[index]?.firstFrame as number;
    await this.ensureSegment();
    const reader = (this.chunk as OpenChunk).reader;
    const live = new LiveState(reader.leadIn, reader.header.options.words.event);
    while (this.nextFrameValue <= frame) {
      live.apply(await this.decodeFrame(this.nextFrameValue));
      this.nextFrameValue++;
    }
    this.tableAt = 0;
    const packet = this.pack(live.frame(reader.heldPieces()), this.dueTables(frame));
    const out: Seeked = { frame, packet: packet.buffer, terrain: await this.ground(frame) };
    if (this.tracks.has("view"))
      out.view = (await this.catchUp("view", frame, frame)) as TrackCatchUp<ViewFrame>;
    if (this.tracks.has("details"))
      out.details = (await this.catchUp("details", frame, frame)) as TrackCatchUp<DetailsFrame>;
    return out;
  }

  // The ground at `frame`: the tiles that differ from the base heights
  // (none in a chunk without a terrain file).
  private async ground(frame: number): Promise<TerrainFrame> {
    const file =
      this.terrain && (await this.awaitTrack("terrain", chunkIndexOf(this.manifest, frame)));
    return file ? file.ground(frame) : { frame, patches: [] };
  }

  // The frame's Sound events from the sound track, after its other events.
  private async addSounds(s: StreamFrame): Promise<void> {
    const sounds = (await this.trackFrame("sound", s.frame)) as SoundFrame | undefined;
    if (sounds) s.events = withSoundEvents(s.events, sounds.events, (n) => this.arena.take(n));
  }

  private pack(f: StreamFrame, tables: TableChange[]): { buffer: ArrayBuffer; bytes: number } {
    const bytes = packetWords(f, tables) * 4;
    const buffer = this.pool.take(bytes);
    packFrame(buffer, f, tables);
    return { buffer, bytes };
  }

  // The table changes not given yet, up to `frame`.
  private dueTables(frame: number): TableChange[] {
    const out: TableChange[] = [];
    const all = this.tableChanges;
    while (this.tableAt < all.length && (all[this.tableAt]?.frame as number) <= frame)
      out.push(all[this.tableAt++] as TableChange);
    return out;
  }

  private async decodeFrame(frame: number): Promise<StreamFrame> {
    const index = chunkIndexOf(this.manifest, frame);
    if (!this.chunk || this.chunk.index !== index || this.chunk.reader.done) {
      this.closeChunk();
      await this.openChunk(index);
    }
    await this.ensureSegment();
    const s = (this.chunk as OpenChunk).reader.frame();
    if (s.frame !== frame) throw new Error(`chunk ${index} gave frame ${s.frame} for ${frame}`);
    this.stats.framesDecoded++;
    return s;
  }

  private async openChunk(index: number): Promise<void> {
    const entry = this.manifest.chunks[index];
    if (!entry) throw new Error(`no chunk ${index}`);
    const body = this.source.stream(entry.file);
    this.stats.requests++;
    const splitter = new ChunkSplitter();
    let words = splitter.header();
    while (!words) {
      await this.waits.around("chunk", entry.file, this.read(body, splitter, entry.file));
      words = splitter.header();
    }
    this.chunk = {
      index,
      reader: new ChunkReader(parseChunkHeader(words), this.tables, this.arena),
      splitter,
      body,
    };
  }

  private closeChunk(): void {
    this.chunk?.reader.release();
    this.chunk?.body.return?.();
    this.chunk = null;
  }

  private async read(
    body: AsyncIterator<Uint8Array>,
    splitter: ChunkSplitter,
    file: string,
  ): Promise<void> {
    const { done, value } = await this.waited(body.next());
    if (done) throw new Error(`${file} ends inside a segment`);
    this.stats.bytesRead += value.length;
    splitter.push(value);
  }

  private async ensureSegment(): Promise<void> {
    const c = this.chunk as OpenChunk;
    if (!c.reader.needsSegment) return;
    let segment = c.splitter.segment();
    while (!segment) {
      const file = this.manifest.chunks[c.index]?.file ?? "chunk";
      await this.waits.around("chunk", file, this.read(c.body, c.splitter, file));
      segment = c.splitter.segment();
    }
    c.reader.beginSegment(segment);
  }

  // Awaits the source, counting the time as waiting (stats.waitMs).
  private async waited<T>(answer: Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await answer;
    } finally {
      this.stats.waitMs += performance.now() - started;
    }
  }

  // ---- tracks ----

  private trackFile(track: Track, index: number): Promise<TrackFile> | null {
    const file = this.manifest.chunks[index]?.tracks?.[track];
    if (!file) return null;
    const key = `${track}:${index}`;
    let found = this.trackFiles.get(key);
    if (!found) {
      this.stats.requests++;
      found = this.source
        .file(file.file)
        .then((bytes) => new TrackFile(track, bytes, () => this.terrain));
      this.trackFiles.set(key, found);
      for (const k of [...this.trackFiles.keys()]) {
        const [t, i] = k.split(":");
        if (t === track && Number(i) < index - 1) this.trackFiles.delete(k);
      }
    }
    return found;
  }

  private awaitTrack(track: Track, index: number): Promise<TrackFile | null> {
    const file = this.trackFile(track, index);
    if (!file) return Promise.resolve(null);
    const name = this.manifest.chunks[index]?.tracks?.[track]?.file ?? "";
    return this.waits.around(track, name, this.waited(file));
  }

  private async trackFrame(track: Track, frame: number): Promise<TrackFrame | undefined> {
    const index = chunkIndexOf(this.manifest, frame);
    const file = await this.awaitTrack(track, index);
    if (!file) return undefined;
    return file.frame(frame);
  }

  private async catchUp(
    track: StateTrack,
    from: number,
    to: number,
  ): Promise<TrackCatchUp<ViewFrame | DetailsFrame> | null> {
    const first = chunkIndexOf(this.manifest, from);
    const start = await this.awaitTrack(track, first);
    if (!start) return null;
    const state = this.trackState(track);
    state.apply(start.start() as ViewFrame & DetailsFrame);
    const frames: (ViewFrame | DetailsFrame)[] = [];
    for (let i = first; i <= chunkIndexOf(this.manifest, Math.max(from, to)); i++) {
      const file = await this.awaitTrack(track, i);
      if (!file) break;
      for (let f = file.firstFrame; f < file.firstFrame + file.count && f <= to; f++) {
        const changes = file.frame(f);
        if (f <= from) state.apply(changes as ViewFrame & DetailsFrame);
        else frames.push(changes as ViewFrame | DetailsFrame);
      }
    }
    return { start: state.asChanges(from), frames };
  }

  // An empty state of the track (its frames up to some frame are given to the page as one).
  private trackState(track: StateTrack): ViewState | DetailsState {
    return track === "view"
      ? new ViewState(this.maxUnits, this.manifest.allyTeams)
      : new DetailsState();
  }
}
