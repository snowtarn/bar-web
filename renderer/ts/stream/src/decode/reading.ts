// What the decoder and the recording's reader (format7/recording-reader.ts) share: the source, what
// was read from it and the time spent waiting for it.
import type { Source } from "../fetch/source.ts";
import type { Manifest } from "../format/manifest.ts";
import type { DetailsFrame } from "../tracks/details-track.ts";
import type { SoundFrame } from "../tracks/sound-track.ts";
import type { TerrainBase, TerrainFrame } from "../tracks/terrain-track.ts";
import type { TrackReader } from "../tracks/track-file.ts";
import type { ViewFrame } from "../tracks/view-track.ts";
import { FrameArena } from "./frame-arena.ts";
import { WaitLog } from "./wait-log.ts";

export interface DecoderStats {
  requests: number;
  bytesRead: number; // decoded bytes read from the source
  framesDecoded: number;
  decodeMs: number; // inside next(), waits for the source included
  waitMs: number; // of decodeMs, waiting for the source (the rest is the decoder's work)
}

export type TrackFrame = ViewFrame | DetailsFrame | SoundFrame | TerrainFrame;

/** Opens a chunk's track at its start (a terrain track over the heights given). */
export type OpenTrack = (heights: TerrainBase) => TrackReader<TrackFrame>;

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
