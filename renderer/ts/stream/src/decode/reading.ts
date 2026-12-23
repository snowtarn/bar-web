// What reading a recording has in common whatever its format: the source and what was read from it,
// with the time spent waiting for it. A format's own reader (format6-reader.ts,
// format7/recording-reader.ts) gives the frames of a chunk and opens its tracks.
import type { TableChange } from "../block/block-writer.ts";
import type { Source } from "../fetch/source.ts";
import type { StreamFrame } from "../format/chunk.ts";
import type { Manifest, Track } from "../format/manifest.ts";
import type { DetailsFrame } from "../tracks/details-track.ts";
import type { SoundFrame } from "../tracks/sound-track.ts";
import type { TerrainBase, TerrainFrame } from "../tracks/terrain-track.ts";
import type { TrackReader } from "../tracks/track-file.ts";
import type { ViewFrame } from "../tracks/view-track.ts";
import { FrameArena } from "./frame-arena.ts";
import type { UnitsBefore } from "./units-before.ts";
import { WaitLog } from "./wait-log.ts";

export interface DecoderStats {
  requests: number;
  bytesRead: number; // decoded bytes read from the source
  framesDecoded: number;
  decodeMs: number; // inside next(), waits for the source included
  waitMs: number; // of decodeMs, waiting for the source (the rest is the decoder's work)
}

/** One chunk's frames, read in their order. */
export interface ChunkFrames {
  readonly done: boolean;
  /** The tables' changes up to the chunk's end that the header does not have, by frame. */
  readonly tableChanges: readonly TableChange[];
  next(): Promise<StreamFrame>;
  /**
   * Reads on to `frame` and gives one frame with everything there is in it. `before` takes the
   * frames on the way.
   */
  seek(frame: number, before: UnitsBefore): Promise<StreamFrame>;
  close(): void;
}

export type TrackFrame = ViewFrame | DetailsFrame | SoundFrame | TerrainFrame;

/** Opens a chunk's track at its start (a terrain track over the heights given). */
export type OpenTrack = (heights: TerrainBase | null) => TrackReader<TrackFrame>;

export interface FormatReader {
  openChunk(index: number): Promise<ChunkFrames>;
  /** Null for a track of which the chunk has nothing. */
  openTrack(track: Track, index: number): Promise<OpenTrack> | null;
}

export class Reading {
  readonly source: Source;
  readonly manifest: Manifest;
  readonly stats: DecoderStats = {
    requests: 0,
    bytesRead: 0,
    framesDecoded: 0,
    decodeMs: 0,
    waitMs: 0,
  };
  readonly waits = new WaitLog(); // what decoding waited for
  readonly arena = new FrameArena(); // the words of the frame being decoded

  constructor(source: Source, manifest: Manifest) {
    this.source = source;
    this.manifest = manifest;
  }

  file(name: string): Promise<Uint8Array> {
    this.stats.requests++;
    return this.source.file(name);
  }

  /** Awaits the source, counting the time as waiting (stats.waitMs). */
  async waited<T>(answer: Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await answer;
    } finally {
      this.stats.waitMs += performance.now() - started;
    }
  }
}
