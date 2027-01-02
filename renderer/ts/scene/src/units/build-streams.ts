// The nano streams of the builders at work (the interface's builder list):
// per nozzle, where its stream starts (a nano piece, placed with the
// unit's interpolated position and orientation and the piece's model-space
// transform; the unit's middle when its nano pieces are not known), where it
// goes (the target's middle, or the place terraformed), the action and the
// target's radius. The shader (BUILD_SHADER) makes the particles.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import { rotate } from "../math/rotate.ts";
import type { BuilderCopy } from "../reader/interface-reader.ts";
import {
  BUILDER_RECORD_WORDS,
  BuilderWord,
  MAX_NANO_PIECES,
  NO_NANO_PIECE,
} from "../reader/layout.ts";

/** Floats per stream: start x y z team, target x y z action, radius builderId nozzleIndex nozzleCount. */
export const STREAM_FLOATS = 12;
/** 24 emission slots shared across the nozzles, plus the two end glows. */
export const STREAM_PARTICLES = 26;

/** What the streams need of the units and their pieces. */
export interface StreamUnits {
  /** Writes x, y, z and the orientation quaternion of unit `id` at out[at .. at + 7]; false if it is not alive. */
  place(id: number, alpha: number, out: Float32Array, at: number): boolean;
  /** Writes the model-space translation of piece `piece` of unit `id` at out[at .. at + 3]; false if unknown. */
  pieceAt(id: number, piece: number, alpha: number, out: Float32Array, at: number): boolean;
  /** The height of the unit's middle above its base. */
  middle(id: number): number;
}

export class BuildStreams implements Growable {
  data: Float32Array;
  count = 0;
  private readonly place = new Float32Array(8);
  private readonly piece = new Float32Array(3);

  constructor(slots = MIN_SLOTS) {
    this.data = new Float32Array(slots * STREAM_FLOATS);
  }

  /** Makes room for `slots` streams: up to MAX_NANO_PIECES per builder at work. */
  reserve(slots: number): void {
    this.data = grown(this.data, slots, STREAM_FLOATS);
  }

  build(builders: BuilderCopy, units: StreamUnits, alpha: number): void {
    this.count = 0;
    for (let b = 0; b < builders.count; b++) {
      const at = b * BUILDER_RECORD_WORDS;
      const id = builders.words[at + BuilderWord.builderId] as number;
      if (!units.place(id, alpha, this.place, 0)) continue;
      const first = this.count;
      this.startAtPieces(builders.words, at, id, units, alpha);
      if (this.count === first) this.startAtMiddle(id, units);
      for (let n = first; n < this.count; n++) this.aim(n, builders, at, id, first);
    }
  }

  private startAtPieces(
    w: Uint32Array,
    at: number,
    id: number,
    units: StreamUnits,
    alpha: number,
  ): void {
    const pieces = w[at + BuilderWord.nanoPieces] as number;
    const known = ((w[at + BuilderWord.actionTargetCountTeam] as number) >>> 16) & 0xff;
    for (let i = 0; i < Math.min(known, MAX_NANO_PIECES); i++) {
      const piece = (pieces >>> (8 * i)) & 0xff;
      if (piece !== NO_NANO_PIECE && units.pieceAt(id, piece, alpha, this.piece, 0)) this.start();
    }
  }

  private startAtMiddle(id: number, units: StreamUnits): void {
    this.piece[0] = 0;
    this.piece[1] = units.middle(id);
    this.piece[2] = 0;
    this.start();
  }

  // The next stream's start: `piece` in the world.
  private start(): void {
    const out = this.count++ * STREAM_FLOATS;
    const p = this.place;
    rotate(p, 3, this.piece, this.data, out);
    // Not a loop: in a loop V8 boxes a number per builder and frame here.
    this.data[out] = (this.data[out] as number) + (p[0] as number);
    this.data[out + 1] = (this.data[out + 1] as number) + (p[1] as number);
    this.data[out + 2] = (this.data[out + 2] as number) + (p[2] as number);
  }

  // The rest of stream `n`, one of those from `first` on that builder `id` (record `at`) has.
  private aim(n: number, { words, floats }: BuilderCopy, at: number, id: number, first: number) {
    const out = n * STREAM_FLOATS;
    const packed = words[at + BuilderWord.actionTargetCountTeam] as number;
    this.data[out + 3] = packed >>> 24;
    for (let k = 0; k < 3; k++)
      this.data[out + 4 + k] = floats[at + BuilderWord.target + k] as number;
    this.data[out + 7] = packed & 0xff;
    this.data[out + 8] = floats[at + BuilderWord.targetRadius] as number;
    this.data[out + 9] = id;
    this.data[out + 10] = n - first;
    this.data[out + 11] = this.count - first;
  }
}
