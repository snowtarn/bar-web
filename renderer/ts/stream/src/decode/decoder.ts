// The engine side of a recorded stream, without an engine: decodes a
// recording frame by frame into the render interface's records (by the reader of the recording's
// format: format6-reader.ts, format7/recording-reader.ts) and packs each frame into a transferable buffer
// (frame-packet.ts) that the page writes into its block (block-writer.ts); it
// holds no block itself. Runs in a worker in the page (decoder-host.ts),
// in-process in tools and tests. What is fetched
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
import { checkWhole } from "../fetch/whole-file.ts";
import { baseHeights, withHeights } from "../format/base-heights.ts";
import type { StreamFrame } from "../format/chunk.ts";
import type { DefNames } from "../format/header.ts";
import { decodeHeightGrid, mapHeights } from "../format/heights.ts";
import { checkManifest, chunkIndexOf, type Manifest, type Track } from "../format/manifest.ts";
import { type DetailsFrame, DetailsState } from "../tracks/details-track.ts";
import { type SoundFrame, withSoundEvents } from "../tracks/sound-track.ts";
import type { TerrainBase, TerrainFrame } from "../tracks/terrain-track.ts";
import { type ViewFrame, ViewState } from "../tracks/view-track.ts";
import { formatOf } from "./formats.ts";
import { packetWords, packFrame } from "./frame-packet.ts";
import { FramePool } from "./frame-pool.ts";
import { ChunkTrack } from "./open-track.ts";
import {
  type ChunkFrames,
  type DecoderStats,
  type FormatReader,
  Reading,
  type TrackFrame,
} from "./reading.ts";
import { type UnitsAt, UnitsBefore } from "./units-before.ts";
import type { WaitLog } from "./wait-log.ts";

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
  before: UnitsAt[]; // the units near the water in the frames before it (units-before.ts)
}

// The decoder's move from the coarse heights to the full ones (float32 bits): the ground at
// `frame` over them, and the ground's changes in every frame decoded after it, over them.
export interface HeightsSwap {
  frame: number;
  heights: Uint32Array;
  ground: TerrainFrame;
  frames: TerrainFrame[]; // those that change the ground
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

type StateTrack = "view" | "details"; // the tracks with a state that a page catches up with

export class StreamDecoder {
  readonly manifest: Manifest;
  readonly pool = new FramePool();
  private readonly reading: Reading;
  private readonly format: FormatReader;
  private readonly tableChanges: TableChange[];
  private base: Patch[] | null;
  private readonly blockBytes: number;
  private readonly maxUnits: number; // the view track's flags per unit id
  private heights: TerrainBase | null; // the heights decoded over: the coarse, then the full ones
  private fullHeights: Promise<TerrainBase> | null = null; // asked for
  private fullArrived: TerrainBase | null = null;
  private readonly defNames: DefNames[];
  private chunk: ChunkFrames | null = null;
  private chunkIndex = -1;
  private tablesUpTo = -1; // the frame up to which the tables' changes were given
  private nextFrameValue: number;
  private readonly tracks = new Set<Track>();
  private readonly openTracks = new Map<string, Promise<ChunkTrack>>();

  private constructor(
    source: Source,
    manifest: Manifest,
    base: Patch[],
    blockBytes: number,
    tableChanges: TableChange[],
    defNames: DefNames[],
  ) {
    this.reading = new Reading(source, manifest);
    this.format = formatOf(manifest).reader(this.reading);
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
    checkWhole(manifest.header, headerBytes);
    const header = formatOf(manifest).start(headerBytes);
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

  get stats(): DecoderStats {
    return this.reading.stats;
  }

  get waits(): WaitLog {
    return this.reading.waits;
  }

  // The terrain track's base: the heights decoded over, if the recording has the track.
  private get terrain(): TerrainBase | null {
    return this.manifest.tracks.includes("terrain") ? this.heights : null;
  }

  // Asks for the full height file (once); resolves once it arrived, at once without one.
  loadFullHeights(): Promise<void> {
    const file = this.manifest.heights?.full;
    if (!file) return Promise.resolve();
    this.fullHeights ??= this.reading.file(file.file).then((bytes) => {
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
    const ground = await this.ground(frame);
    const frames: TerrainFrame[] = [];
    for (let f = frame + 1; f < this.nextFrameValue && this.terrain; f++) {
      const changes = (await this.trackFrame("terrain", f)) as TerrainFrame | undefined;
      if (changes && changes.patches.length > 0) frames.push(changes);
    }
    return { frame, heights: full.heights.slice(), ground, frames };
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
    const s = await this.nextInChunk(frame);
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
    const chunk = await this.openChunk(chunkIndexOf(m, frame));
    const before = new UnitsBefore(frame);
    const everything = await chunk.seek(frame, before);
    this.nextFrameValue = frame + 1;
    this.tablesUpTo = -1;
    const packet = this.pack(everything, this.dueTables(frame));
    const terrain = await this.ground(frame);
    const out: Seeked = { frame, packet: packet.buffer, terrain, before: before.frames };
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
    if (sounds)
      s.events = withSoundEvents(s.events, sounds.events, (n) => this.reading.arena.take(n));
  }

  private pack(f: StreamFrame, tables: TableChange[]): { buffer: ArrayBuffer; bytes: number } {
    const bytes = packetWords(f, tables) * 4;
    const buffer = this.pool.take(bytes);
    packFrame(buffer, f, tables);
    return { buffer, bytes };
  }

  // The table changes not given yet, up to `frame`.
  private dueTables(frame: number): TableChange[] {
    const from = this.tablesUpTo;
    this.tablesUpTo = frame;
    return [...this.tableChanges, ...(this.chunk?.tableChanges ?? [])].filter(
      (c) => c.frame > from && c.frame <= frame,
    );
  }

  private async nextInChunk(frame: number): Promise<StreamFrame> {
    const index = chunkIndexOf(this.manifest, frame);
    if (!this.chunk || this.chunkIndex !== index || this.chunk.done) await this.openChunk(index);
    const s = await (this.chunk as ChunkFrames).next();
    if (s.frame !== frame) throw new Error(`chunk ${index} gave frame ${s.frame} for ${frame}`);
    return s;
  }

  private async openChunk(index: number): Promise<ChunkFrames> {
    this.chunk?.close();
    this.chunk = null;
    this.chunk = await this.format.openChunk(index);
    this.chunkIndex = index;
    return this.chunk;
  }

  // ---- tracks ----

  private trackOf(track: Track, index: number): Promise<ChunkTrack> | null {
    const key = `${track}:${index}`;
    const known = this.openTracks.get(key);
    if (known) return known;
    const opened = this.format.openTrack(track, index);
    if (!opened) return null;
    const found = opened.then((open) => new ChunkTrack(track, open, () => this.terrain));
    this.openTracks.set(key, found);
    found.catch(() => this.openTracks.delete(key)); // opened anew when it is asked for again
    for (const k of [...this.openTracks.keys()]) {
      const [t, i] = k.split(":");
      if (t === track && Number(i) < index - 1) this.openTracks.delete(k);
    }
    return found;
  }

  private awaitTrack(track: Track, index: number): Promise<ChunkTrack | null> {
    const opened = this.trackOf(track, index);
    if (!opened) return Promise.resolve(null);
    const chunk = this.manifest.chunks[index];
    const name = chunk?.tracks?.[track]?.file ?? chunk?.file ?? "";
    return this.waits.around(track, name, this.reading.waited(opened));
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
