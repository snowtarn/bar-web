// A chunk's track, read frame by frame as they are asked for (in order; asking for an earlier frame
// reads it again from its start). A terrain track is read over the decoder's heights of the
// moment: after a heights swap, again from its start.
import type { Track } from "../format/manifest.ts";
import type { TerrainBase, TerrainFrame, TerrainReader } from "../tracks/terrain-track.ts";
import type { StateReader, TrackReader } from "../tracks/track-file.ts";
import type { OpenTrack, TrackFrame } from "./reading.ts";

export class ChunkTrack {
  private readonly track: Track;
  private readonly openAt: OpenTrack;
  private readonly heights: () => TerrainBase | null;
  private openedOver: TerrainBase | null = null; // the heights the reader reads over
  private reader: TrackReader<TrackFrame>;
  private at: number; // the frame the reader gives next

  constructor(track: Track, open: OpenTrack, heights: () => TerrainBase | null) {
    this.track = track;
    this.openAt = open;
    this.heights = heights;
    this.reader = this.open();
    this.at = this.reader.firstFrame;
  }

  get firstFrame(): number {
    return this.reader.firstFrame;
  }

  get count(): number {
    return this.reader.count;
  }

  // The state at the chunk's start, of a track that has one.
  start(): TrackFrame {
    return (this.open() as StateReader<TrackFrame>).start;
  }

  frame(frame: number): TrackFrame {
    this.rewindTo(frame);
    this.skipTo(frame);
    this.at++;
    return this.reader.next();
  }

  // The ground at `frame` (a frame of this chunk, or the one before its first): the tiles
  // that differ from the base. The frame after it is read on from there.
  ground(frame: number): TerrainFrame {
    this.rewindTo(frame + 1);
    this.skipTo(frame + 1);
    return (this.reader as TerrainReader).state.tiles(frame);
  }

  // Reads again from the start when `frame` has been read, or read over other heights.
  private rewindTo(frame: number): void {
    if (frame >= this.at && !this.stale()) return;
    this.reader = this.open();
    this.at = this.reader.firstFrame;
  }

  // Reads on until `frame` is the one the reader gives next.
  private skipTo(frame: number): void {
    for (; this.at < frame; this.at++) this.reader.next();
  }

  // A terrain reader opened over other heights than the decoder's now.
  private stale(): boolean {
    return this.track === "terrain" && this.openedOver !== this.heights();
  }

  private open(): TrackReader<TrackFrame> {
    this.openedOver = this.heights();
    return this.openAt(this.openedOver);
  }
}
