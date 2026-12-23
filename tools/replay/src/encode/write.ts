// Writes a recording's output directory from a raw recording: manifest.json,
// header.bin, the map's height files (heights.bin and heights-coarse.bin, height-files.ts;
// a lossless tier keeps its heights in the header) and chunks/NNNNNN.bin (with the tracks asked for,
// chunks/NNNNNN.view.bin, .details.bin and .sound.bin, and where the ground
// changed or had changed, chunks/NNNNNN.terrain.bin), each compressed file stored
// as it is to be served (with its Content-Encoding named in the manifest). The
// chunks are encoded here, one after the other (each needs the state the one
// before left), and compressed on libuv's threads (compress-pool.ts). The
// output depends only on the input and the options (no times, no paths, not
// the number of threads), so the same input gives the same bytes.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withoutHeights } from "../../../../renderer/ts/stream/src/format/base-heights.ts";
import {
  ChunkBuilder,
  type ChunkOptions,
  StreamState,
} from "../../../../renderer/ts/stream/src/format/chunk.ts";
import { encodeHeader } from "../../../../renderer/ts/stream/src/format/header.ts";
import type {
  Manifest,
  ManifestChunk,
  ManifestFile,
  Track,
} from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { FORMAT_NAME, FORMAT_VERSION } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { isLossless } from "../../../../renderer/ts/stream/src/format/quantise.ts";
import {
  type DetailsFrame,
  DetailsState,
  encodeDetailsChunk,
} from "../../../../renderer/ts/stream/src/tracks/details-track.ts";
import {
  encodeSoundChunk,
  type SoundFrame,
  splitSoundEvents,
} from "../../../../renderer/ts/stream/src/tracks/sound-track.ts";
import {
  encodeTerrainChunk,
  type TerrainBase,
  TerrainState,
} from "../../../../renderer/ts/stream/src/tracks/terrain-track.ts";
import {
  encodeViewChunk,
  type ViewFrame,
  ViewState,
} from "../../../../renderer/ts/stream/src/tracks/view-track.ts";
import { sha256Hex } from "../common/hash.ts";
import { suffixOf } from "./compress.ts";
import { CompressPool } from "./compress-pool.ts";
import { type HeightFiles, heightFilesOf, writeHeightFiles } from "./height-files.ts";
import { Recording, recordWords } from "./recording.ts";
import type { Frame } from "./replay.ts";
import { writeInTierThreads } from "./tier-threads.ts";
import { quantisationNamed } from "./tiers.ts";

export interface WriteOptions {
  chunkFrames: number;
  tier: string; // tiers.ts: full, thin or lossless
  compressor: string; // e.g. brotli-11
  threads?: number; // files compressed at a time (default: CompressPool's)
  tracks?: Track[]; // which optional tracks to write (default: all the recording has)
  // (without the sound track, Sound events stay in the chunks)
  stablePlayers?: boolean; // the players table without CPU usage: the same replay gives the same bytes (stable-players.ts)
  follow?: boolean; // the raw file is still being recorded (raw.ts rawFileStream)
}

export interface ReplayIdentity {
  id: string;
  fileName?: string; // a game recorded live has no file
  sha256?: string;
  engineVersion: string;
  gameVersion: string;
  map: string;
}

const chunkName = (index: number, kind: string, encoding: string) =>
  `chunks/${String(index).padStart(6, "0")}${kind === "base" ? "" : `.${kind}`}.bin${suffixOf(encoding)}`;

export function encodingOf(compressor: string): string {
  if (compressor.startsWith("brotli")) return "br";
  if (compressor.startsWith("zstd")) return "zstd";
  return "identity";
}

// What the encoder keeps across chunks: the base stream's state and the tracks'.
class Encoder {
  readonly state: StreamState;
  readonly options: ChunkOptions;
  readonly view: ViewState | null;
  readonly details: DetailsState | null;
  readonly sound: boolean; // Sound events in their own track
  readonly terrain: TerrainState; // the ground, always carried where it changed
  private open: OpenChunk | null = null;
  terrainFiles = 0; // chunks with a terrain file so far
  private readonly quantised: boolean; // the tracks' values too

  // heights: the ground at the start, as the reader has it (the header's, or the height files').
  constructor(recording: Recording, o: WriteOptions, heights: TerrainBase) {
    const start = recording.start;
    if (!start) throw new Error("no start");
    const words = recordWords(start.replay);
    this.state = new StreamState(start.features, words.event);
    this.options = { quantisation: quantisationNamed(o.tier), words };
    this.quantised = !isLossless(this.options.quantisation);
    const tracks = o.tracks ?? ["view", "details", "sound"];
    const allyTeams = allyTeamsOf(start.tables[1] as Uint8Array);
    this.view = tracks.includes("view")
      ? new ViewState(start.replay.layout.maxUnits, allyTeams)
      : null;
    this.details = tracks.includes("details") ? new DetailsState() : null;
    this.sound = tracks.includes("sound");
    this.terrain = new TerrainState(heights, this.quantised);
  }

  // Takes the next frame of the chunk. The base stream is encoded at once; of the tracks
  // only what they need is kept until the chunk ends, never the frame's unit records.
  add(f: Frame): void {
    this.open ??= new OpenChunk(f.frame, new ChunkBuilder(this.state, this.options));
    const open = this.open;
    const events = this.sound ? open.takeSounds(f) : f.events;
    open.base.add(events === f.events ? f : { ...f, events });
    open.frames.push({ frame: f.frame, view: f.view, details: f.details, terrain: f.terrain });
  }

  // The open chunk's files, uncompressed, in the order base, view, details, sound, terrain.
  finishChunk(): { kind: string; bytes: Uint8Array }[] {
    const chunk = this.open;
    if (!chunk) throw new Error("no frames in the chunk");
    this.open = null;
    const { first, frames, sounds } = chunk;
    const out = [{ kind: "base", bytes: chunk.base.finish() }];
    if (this.view) {
      const views: ViewFrame[] = frames.map((f) => f.view);
      out.push({
        kind: "view",
        bytes: encodeViewChunk(this.view, first, frames.length, views, this.quantised),
      });
      for (const v of views) this.view.apply(v);
    }
    if (this.details) {
      const details: DetailsFrame[] = frames.map((f) => f.details);
      out.push({
        kind: "details",
        bytes: encodeDetailsChunk(this.details, first, frames.length, details, this.quantised),
      });
      for (const d of details) this.details.apply(d);
    }
    if (this.sound)
      out.push({
        kind: "sound",
        bytes: encodeSoundChunk(first, frames.length, sounds, this.quantised),
      });
    const terrain = encodeTerrainChunk(
      this.terrain,
      first,
      frames.length,
      frames.map((f) => ({ frame: f.frame, patches: f.terrain })),
      this.quantised,
    );
    if (terrain) {
      out.push({ kind: "terrain", bytes: terrain });
      this.terrainFiles++;
    }
    return out;
  }
}

// What a chunk keeps of each frame until it ends: the tracks' parts.
interface TrackFrame {
  frame: number;
  view: ViewFrame;
  details: DetailsFrame;
  terrain: Frame["terrain"];
}

// A chunk being encoded: its base stream (encoded frame by frame) and its tracks' frames.
class OpenChunk {
  readonly first: number;
  readonly base: ChunkBuilder;
  readonly frames: TrackFrame[] = [];
  readonly sounds: SoundFrame[] = [];

  constructor(first: number, base: ChunkBuilder) {
    this.first = first;
    this.base = base;
  }

  // The frame's events without its Sound events, which are kept for the sound track.
  takeSounds(f: Frame): Uint32Array {
    const split = splitSoundEvents(f.events);
    if (split.sounds.length > 0) this.sounds.push({ frame: f.frame, events: split.sounds });
    return split.rest;
  }
}

function startOf(recording: Recording) {
  if (!recording.start) throw new Error("no start");
  return recording.start;
}

// The heightmap at the stream's start (the header's), from the recording's base patches.
function terrainBaseOf(recording: Recording): TerrainBase {
  const start = startOf(recording);
  const { offset, width, height } = start.replay.layout.heightmap;
  const patch = start.base.find((p) => p.offset === offset);
  if (!patch) throw new Error("no heightmap in the stream's base");
  const copy = new Uint8Array(width * height * 4); // patches may be unaligned views (or Node buffers)
  copy.set(patch.bytes.subarray(0, copy.length));
  return { heights: new Uint32Array(copy.buffer), width, height };
}

export interface TierOutput {
  tier: string; // tiers.ts: full, thin or lossless
  outDir: string;
}

// One tier's output directory, filled chunk by chunk as the frames are read.
class TierWriter {
  readonly out: TierOutput;
  private readonly o: WriteOptions;
  private readonly pool: CompressPool;
  private readonly encoding: string;
  private readonly pending: Promise<ManifestChunk>[] = [];
  encoder: Encoder | null = null;
  private heights: HeightFiles | null = null; // null: in the header (a lossless tier)
  private openFrames = 0; // frames in the open chunk
  private openFirst: number | null = null; // its first frame

  constructor(out: TierOutput, o: WriteOptions, pool: CompressPool) {
    this.out = out;
    this.o = { ...o, tier: out.tier };
    this.pool = pool;
    this.encoding = encodingOf(o.compressor);
    mkdirSync(join(out.outDir, "chunks"), { recursive: true });
  }

  // Adds a frame to the open chunk.
  add(recording: Recording, frame: Frame): void {
    this.encoder ??= this.startEncoder(recording);
    this.encoder.add(frame);
    this.openFrames++;
    this.openFirst ??= frame.frame;
  }

  // The encoder, over the heights the reader will have: the height files' unless lossless.
  private startEncoder(recording: Recording): Encoder {
    const separate = !isLossless(quantisationNamed(this.o.tier));
    this.heights = separate ? heightFilesOf(startOf(recording).base) : null;
    return new Encoder(recording, this.o, this.heights?.heights ?? terrainBaseOf(recording));
  }

  // Ends the open chunk; its files are compressed and written as the pool gets to them.
  endChunk(): void {
    const encoder = this.encoder;
    const first = this.openFirst;
    if (!encoder || first === null) return;
    const frames = this.openFrames;
    this.openFrames = 0;
    this.openFirst = null;
    const index = this.pending.length;
    const files = encoder.finishChunk().map((f) => this.store(index, f.kind, f.bytes));
    this.pending.push(
      Promise.all(files).then(([base, ...rest]) =>
        chunkEntry(base?.file as ManifestFile, rest, first, frames),
      ),
    );
  }

  private async store(
    index: number,
    kind: string,
    bytes: Uint8Array,
  ): Promise<{ kind: string; file: ManifestFile }> {
    const compressed = await this.pool.compress(bytes);
    const file = chunkName(index, kind, this.encoding);
    writeFileSync(join(this.out.outDir, file), compressed);
    return { kind, file: { file, bytes: compressed.length, sha256: sha256Hex(compressed) } };
  }

  // The header and the manifest, once every frame was read.
  async finish(recording: Recording, span: FrameSpan, replay: ReplayIdentity): Promise<Manifest> {
    const chunks = await Promise.all(this.pending);
    const start = recording.start;
    const encoder = this.encoder;
    if (!start || !encoder) throw new Error("no frames");
    const header = await this.pool.compress(
      encodeHeader({
        interfaceVersion: start.header.interfaceVersion,
        blockBytes: start.header.blockBytes,
        base: this.heights ? withoutHeights(start.base) : start.base,
        tableChanges: recording.tableChanges,
        defNames: recording.defNames,
      }),
    );
    const headerFile = `header.bin${suffixOf(this.encoding)}`;
    writeFileSync(join(this.out.outDir, headerFile), header);
    const heights =
      this.heights && (await writeHeightFiles(this.out.outDir, this.heights, this.encoding));
    const manifest: Manifest = {
      format: FORMAT_NAME,
      formatVersion: FORMAT_VERSION,
      interfaceVersion: start.header.interfaceVersion,
      replay,
      frames: { first: span.first, last: span.last, count: span.count, perSecond: 30 },
      chunkFrames: this.o.chunkFrames,
      segmentFrames: encoder.options.segmentFrames ?? 30,
      tier: this.o.tier,
      quantisation: encoder.options.quantisation,
      encoding: this.encoding,
      compressor: this.o.compressor,
      allyTeams: encoder.view?.teams.length ?? 0,
      tracks: tracksOf(encoder),
      header: { file: headerFile, bytes: header.length, sha256: sha256Hex(header) },
      ...(heights ? { heights } : {}),
      chunks,
    };
    writeFileSync(join(this.out.outDir, "manifest.json"), `${JSON.stringify(manifest, null, 1)}\n`);
    return manifest;
  }
}

interface FrameSpan {
  first: number;
  last: number;
  count: number;
}

// Writes one output directory per tier from one reading of the raw recording;
// each is the same as writeRecording would write it alone. Several tiers are
// encoded on a thread each (tier-threads.ts).
export async function writeRecordings(
  rawPath: string,
  outputs: TierOutput[],
  o: WriteOptions,
  replay: ReplayIdentity,
): Promise<Manifest[]> {
  if (outputs.length > 1) return writeInTierThreads(rawPath, outputs, o, replay);
  return writeOnThisThread(rawPath, outputs, o, replay);
}

async function writeOnThisThread(
  rawPath: string,
  outputs: TierOutput[],
  o: WriteOptions,
  replay: ReplayIdentity,
): Promise<Manifest[]> {
  const pool = new CompressPool(o.compressor, o.threads);
  const writers = outputs.map((out) => new TierWriter(out, o, pool));
  const recording = new Recording(o.stablePlayers, false);
  const span: FrameSpan = { first: 0, last: 0, count: 0 };
  let inChunk = 0;
  const flush = async () => {
    if (inChunk === 0) return;
    for (const w of writers) w.endChunk();
    inChunk = 0;
    await pool.drained(); // at most a few files wait to be compressed
  };
  for await (const f of recording.frames(rawPath, o.follow)) {
    if (span.count === 0) span.first = f.frame;
    span.last = f.frame;
    span.count++;
    for (const w of writers) w.add(recording, f);
    if (++inChunk === o.chunkFrames) await flush();
  }
  await flush();
  if (span.count === 0) throw new Error(`${rawPath}: no frames`);
  return await Promise.all(writers.map((w) => w.finish(recording, span, replay)));
}

export async function writeRecording(
  rawPath: string,
  outDir: string,
  o: WriteOptions,
  replay: ReplayIdentity,
): Promise<Manifest> {
  const [manifest] = await writeRecordings(rawPath, [{ tier: o.tier, outDir }], o, replay);
  return manifest as Manifest;
}

function tracksOf(encoder: Encoder | null): Track[] {
  const kinds: Track[] = [];
  if (encoder?.view) kinds.push("view");
  if (encoder?.details) kinds.push("details");
  if (encoder?.sound) kinds.push("sound");
  if (encoder && encoder.terrainFiles > 0) kinds.push("terrain");
  return kinds;
}

// The ally teams of a team table's present teams (ally team ids 0..n-1).
export function allyTeamsOf(teams: Uint8Array): number {
  const view = new DataView(teams.buffer, teams.byteOffset, teams.byteLength);
  const count = view.getUint32(4, true);
  const recordBytes = view.getUint32(8, true);
  const recordsOffset = view.getUint32(12, true);
  let n = 0;
  for (let t = 0; t < count; t++) {
    const at = recordsOffset + t * recordBytes;
    if ((view.getUint32(at + 12, true) & 1) !== 0)
      n = Math.max(n, view.getUint32(at + 4, true) + 1);
  }
  return n;
}

function chunkEntry(
  base: ManifestFile,
  rest: { kind: string; file: ManifestFile }[],
  firstFrame: number,
  frames: number,
): ManifestChunk {
  const tracks = Object.fromEntries(rest.map((r) => [r.kind, r.file]));
  return { ...base, firstFrame, frames, ...(rest.length > 0 ? { tracks } : {}) };
}
