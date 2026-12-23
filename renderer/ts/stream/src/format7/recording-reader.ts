// Reads the chunks and tracks of a recording (docs/recorded-stream-7.md). A chunk is read
// whole, with its world file; its tracks lie in those same two files, so opening one later reads
// nothing more.
import type { TableChange } from "../block/block-writer.ts";
import type { OpenTrack, Reading } from "../decode/reading.ts";
import type { UnitsBefore } from "../decode/units-before.ts";
import { checkWhole } from "../fetch/whole-file.ts";
import type { StreamFrame } from "../format/frame.ts";
import type { ColumnFile, ManifestChunk, Track } from "../format/manifest.ts";
import type { TerrainBase } from "../tracks/terrain-track.ts";
import { ChunkReader7, type Span } from "./chunk.ts";
import { ColumnReader } from "./columns.ts";
import { detailsReader } from "./details.ts";
import { groundReader } from "./ground.ts";
import { soundReader } from "./sound.ts";
import { viewReader } from "./view.ts";

/** Files kept: two chunks and their world files (a heights swap looks one chunk back). */
const KEPT_FILES = 4;

/** One chunk's frames, read in their order. */
export class ChunkFrames {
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

  next(): StreamFrame {
    if (this.whole) return this.everything(0);
    this.reading.stats.framesDecoded++;
    return this.reader.next();
  }

  /**
   * Reads on to `frame` and gives one frame with everything there is in it. `before` takes the
   * frames on the way.
   */
  seek(frame: number, before: UnitsBefore): StreamFrame {
    return this.everything(frame - this.reader.span.firstFrame, before);
  }

  /** The tables' changes up to the chunk's end, by frame. */
  get tableChanges(): readonly TableChange[] {
    return this.reader.tableChanges;
  }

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
  heights: TerrainBase,
) {
  if (track === "view") return viewReader(c, firstFrame, frames);
  if (track === "details") return detailsReader(c, firstFrame, frames);
  if (track === "sound") return soundReader(c, firstFrame, frames);
  return groundReader(world, c, heights, firstFrame, frames);
}

export class RecordingReader {
  private readonly reading: Reading;
  private readonly kept = new Map<string, Promise<ColumnReader>>(); // by name, the last used last

  constructor(reading: Reading) {
    this.reading = reading;
  }

  async openChunk(index: number): Promise<ChunkFrames> {
    const { reading } = this;
    const chunk = this.chunk(index);
    const files = reading.waited(this.filesOf(chunk));
    const [world, c] = await reading.waits.around("chunk", chunk.file, files);
    const whole = index === 0; // no chunk was played before it
    return new ChunkFrames(new ChunkReader7(world, c, chunk, reading.arena), reading, whole);
  }

  async openTrack(track: Track, index: number): Promise<OpenTrack> {
    const chunk = this.chunk(index);
    const [world, c] = await this.filesOf(chunk);
    return (heights) => trackReader(track, world, c, chunk, heights);
  }

  private chunk(index: number): ManifestChunk {
    const chunk = this.reading.manifest.chunks[index];
    if (!chunk) throw new Error(`no chunk ${index}`);
    return chunk;
  }

  private filesOf(chunk: ManifestChunk): Promise<[world: ColumnReader, chunk: ColumnReader]> {
    return Promise.all([this.columnsOf(chunk.world), this.columnsOf(chunk)]);
  }

  private columnsOf(f: ColumnFile): Promise<ColumnReader> {
    const columns = this.kept.get(f.file) ?? this.read(f);
    this.kept.delete(f.file);
    this.kept.set(f.file, columns);
    for (const name of [...this.kept.keys()].slice(0, -KEPT_FILES)) this.kept.delete(name);
    columns.catch(() => this.kept.delete(f.file)); // read anew when it is asked for again
    return columns;
  }

  private async read(f: ColumnFile): Promise<ColumnReader> {
    const bytes = await this.reading.file(f.file);
    checkWhole(f, bytes);
    this.reading.stats.bytesRead += bytes.length;
    return new ColumnReader(this.reading.manifest.columns, bytes);
  }
}
