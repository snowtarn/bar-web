// Reads the chunks and tracks of a format 6 recording (and 5; docs/recorded-stream.md): a file each.
// A chunk is read from its source as its segments are needed (one second of frames), never whole.
import {
  ChunkReader,
  ChunkSplitter,
  LEAD_IN_FRAMES,
  parseChunkHeader,
  type RegionWrite,
  type StreamFrame,
} from "../format/chunk.ts";
import type { Track } from "../format/manifest.ts";
import { detailsChunkReader } from "../tracks/details-track.ts";
import { soundChunkReader } from "../tracks/sound-track.ts";
import { type TerrainBase, terrainChunkReader } from "../tracks/terrain-track.ts";
import { viewChunkReader } from "../tracks/view-track.ts";
import { ArrayPool } from "./array-pool.ts";
import { isLargeBlast } from "./large-blast.ts";
import type { ChunkFrames, FormatReader, OpenTrack, Reading } from "./reading.ts";
import type { UnitsBefore } from "./units-before.ts";

const PROJECTILE_LIVE = 1; // flags, word 15 of a projectile record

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

  // One frame that publishes it all: the events of the frames just before, and the large
  // explosions of all the frames read (from the chunk's lead-in on).
  frame(pieces: StreamFrame["pieces"]): StreamFrame {
    const f = this.last as StreamFrame;
    const recent = this.events.filter(
      (e) => ((e[0] as number) | 0) > f.frame - LEAD_IN_FRAMES || isLargeBlast(e),
    );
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

// A chunk's file while it is read.
interface Body {
  file: string;
  reading: Reading;
  body: AsyncIterator<Uint8Array>;
  splitter: ChunkSplitter;
}

class ChunkFile implements ChunkFrames {
  readonly tableChanges = []; // the header has them all
  private readonly from: Body;
  private readonly reader: ChunkReader;

  static async open(file: string, reading: Reading, tables: ArrayPool): Promise<ChunkFile> {
    reading.stats.requests++;
    const body = reading.source.stream(file);
    const from = { file, reading, body, splitter: new ChunkSplitter() };
    const words = await readUntil(() => from.splitter.header(), from);
    return new ChunkFile(from, new ChunkReader(parseChunkHeader(words), tables, reading.arena));
  }

  private constructor(from: Body, reader: ChunkReader) {
    this.from = from;
    this.reader = reader;
  }

  get done(): boolean {
    return this.reader.done;
  }

  async next(): Promise<StreamFrame> {
    await this.ensureSegment();
    this.from.reading.stats.framesDecoded++;
    return this.reader.frame();
  }

  async seek(frame: number, before: UnitsBefore): Promise<StreamFrame> {
    await this.ensureSegment();
    const live = new LiveState(this.reader.leadIn, this.reader.header.options.words.event);
    let last: StreamFrame;
    do {
      last = await this.next();
      live.apply(last);
      before.add(last);
    } while (last.frame < frame);
    return live.frame(this.reader.heldPieces());
  }

  close(): void {
    this.reader.release();
    this.from.body.return?.();
  }

  private async ensureSegment(): Promise<void> {
    if (!this.reader.needsSegment) return;
    this.reader.beginSegment(await readUntil(() => this.from.splitter.segment(), this.from));
  }
}

// Reads on in a chunk's file until `part` is there.
async function readUntil<T>(part: () => T | null, from: Body): Promise<T> {
  for (;;) {
    const found = part();
    if (found) return found;
    await from.reading.waits.around("chunk", from.file, readPiece(from));
  }
}

async function readPiece({ file, reading, body, splitter }: Body): Promise<void> {
  const { done, value } = await reading.waited(body.next());
  if (done) throw new Error(`${file} ends inside a segment`);
  reading.stats.bytesRead += value.length;
  splitter.push(value);
}

function trackReader(track: Track, bytes: Uint8Array, heights: TerrainBase | null) {
  if (track === "view") return viewChunkReader(bytes);
  if (track === "details") return detailsChunkReader(bytes);
  if (track === "sound") return soundChunkReader(bytes);
  if (!heights) throw new Error("a terrain track without the map's heights");
  return terrainChunkReader(bytes, heights);
}

export class Format6Reader implements FormatReader {
  private readonly reading: Reading;
  private readonly tables = new ArrayPool(); // the chunks' per-unit tables, for the next chunk

  constructor(reading: Reading) {
    this.reading = reading;
  }

  openChunk(index: number): Promise<ChunkFrames> {
    const entry = this.reading.manifest.chunks[index];
    if (!entry) throw new Error(`no chunk ${index}`);
    return ChunkFile.open(entry.file, this.reading, this.tables);
  }

  openTrack(track: Track, index: number): Promise<OpenTrack> | null {
    const file = this.reading.manifest.chunks[index]?.tracks?.[track];
    if (!file) return null;
    return this.reading
      .file(file.file)
      .then((bytes) => (heights: TerrainBase | null) => trackReader(track, bytes, heights));
  }
}
