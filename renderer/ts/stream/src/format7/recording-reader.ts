// Reads the chunks and tracks of a format 7 recording (docs/recorded-stream-7.md). A chunk is read
// whole, with its world file; its tracks lie in those same two files, so opening one later reads
// nothing more.
import type { TableChange } from "../block/block-writer.ts";
import type { ChunkFrames, FormatReader, OpenTrack, Reading } from "../decode/reading.ts";
import type { UnitsBefore } from "../decode/units-before.ts";
import { checkWhole } from "../fetch/whole-file.ts";
import type { StreamFrame } from "../format/chunk.ts";
import type { ManifestFile, Track } from "../format/manifest.ts";
import type { TerrainBase } from "../tracks/terrain-track.ts";
import { ChunkReader7, type Span } from "./chunk.ts";
import { ColumnReader } from "./columns.ts";
import { detailsReader } from "./details.ts";
import { groundReader } from "./ground.ts";
import type { Chunk7, Manifest7 } from "./index-file.ts";
import { soundReader } from "./sound.ts";
import { viewReader } from "./view.ts";

/** Files kept: two chunks and their world files (a heights swap looks one chunk back). */
const KEPT_FILES = 4;

class Frames7 implements ChunkFrames {
  private readonly reader: ChunkReader7;
  private readonly reading: Reading;
  private whole: boolean; // the next frame gives everything there is, not what changes

  constructor(reader: ChunkReader7, reading: Reading, whole: boolean) {
    this.reader = reader;
    this.reading = reading;
    this.whole = whole;
  }

  get done(): boolean {
    return this.reader.done;
  }

  async next(): Promise<StreamFrame> {
    if (this.whole) return this.everything(0);
    this.reading.stats.framesDecoded++;
    return this.reader.next();
  }

  async seek(frame: number, before: UnitsBefore): Promise<StreamFrame> {
    return this.everything(frame - this.reader.span.firstFrame, before);
  }

  get tableChanges(): readonly TableChange[] {
    return this.reader.tableChanges;
  }

  close(): void {}

  private everything(t: number, before?: UnitsBefore): StreamFrame {
    this.whole = false;
    this.reading.stats.framesDecoded += t + 1;
    return this.reader.everything(t, before);
  }
}

function trackReader(
  track: Track,
  world: ColumnReader,
  c: ColumnReader,
  { firstFrame, frames }: Span,
  heights: TerrainBase | null,
) {
  if (track === "view") return viewReader(c, firstFrame, frames);
  if (track === "details") return detailsReader(c, firstFrame, frames);
  if (track === "sound") return soundReader(c, firstFrame, frames);
  return groundReader(world, c, heights as TerrainBase, firstFrame, frames);
}

export class Format7Reader implements FormatReader {
  private readonly reading: Reading;
  private readonly manifest: Manifest7;
  private readonly kept = new Map<string, Promise<ColumnReader>>(); // by name, the last used last

  constructor(reading: Reading, manifest: Manifest7) {
    this.reading = reading;
    this.manifest = manifest;
  }

  async openChunk(index: number): Promise<ChunkFrames> {
    const { reading } = this;
    const chunk = this.chunk(index);
    const files = reading.waited(this.filesOf(chunk));
    const [world, c] = await reading.waits.around("chunk", chunk.file, files);
    const whole = index === 0; // no chunk was played before it
    return new Frames7(new ChunkReader7(world, c, chunk, reading.arena), reading, whole);
  }

  async openTrack(track: Track, index: number): Promise<OpenTrack> {
    const chunk = this.chunk(index);
    const [world, c] = await this.filesOf(chunk);
    return (heights) => trackReader(track, world, c, chunk, heights);
  }

  private chunk(index: number): Chunk7 {
    const chunk = this.manifest.chunks[index];
    if (!chunk) throw new Error(`no chunk ${index}`);
    return chunk;
  }

  private filesOf(chunk: Chunk7): Promise<[world: ColumnReader, chunk: ColumnReader]> {
    return Promise.all([this.columnsOf(chunk.world), this.columnsOf(chunk)]);
  }

  private columnsOf(f: ManifestFile): Promise<ColumnReader> {
    const columns = this.kept.get(f.file) ?? this.read(f);
    this.kept.delete(f.file);
    this.kept.set(f.file, columns);
    for (const name of [...this.kept.keys()].slice(0, -KEPT_FILES)) this.kept.delete(name);
    columns.catch(() => this.kept.delete(f.file)); // read anew when it is asked for again
    return columns;
  }

  private async read(f: ManifestFile): Promise<ColumnReader> {
    const bytes = await this.reading.file(f.file);
    checkWhole(f, bytes);
    this.reading.stats.bytesRead += bytes.length;
    return new ColumnReader(this.manifest.columns, bytes);
  }
}
