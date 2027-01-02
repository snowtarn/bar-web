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

  /** Makes room for `slots` streams (at least one per visible builder). */
  reserve(slots: number): void {
    this.data = grown(this.data, slots, STREAM_FLOATS);
  }

  build(builders: BuilderCopy, units: StreamUnits, alpha: number): void {
    this.count = 0;
    const w = builders.words;
    const f = builders.floats;
    for (let b = 0; b < builders.count; b++) {
      const at = b * BUILDER_RECORD_WORDS;
      const id = w[at + BuilderWord.builderId] as number;
      if (!units.place(id, alpha, this.place, 0)) continue;
      const packed = w[at + BuilderWord.actionTargetCountTeam] as number;
      const nano = w[at + BuilderWord.nanoPieces] as number;
      const count = Math.min(MAX_NANO_PIECES, (packed >>> 16) & 0xff);
      const first = this.count;
      if ((first + Math.max(1, count)) * STREAM_FLOATS > this.data.length)
        this.reserve(first + Math.max(1, count));
      for (let i = 0; i < count; i++) {
        const piece = (nano >>> (8 * i)) & 0xff;
        if (piece !== NO_NANO_PIECE && units.pieceAt(id, piece, alpha, this.piece, 0)) this.start();
      }
      if (first === this.count) {
        this.piece[0] = 0;
        this.piece[1] = units.middle(id);
        this.piece[2] = 0;
        this.start();
      }
      for (let i = first; i < this.count; i++) {
        const out = i * STREAM_FLOATS;
        this.data[out + 3] = packed >>> 24;
        for (let k = 0; k < 3; k++)
          this.data[out + 4 + k] = f[at + BuilderWord.target + k] as number;
        this.data[out + 7] = packed & 0xff;
        this.data[out + 8] = f[at + BuilderWord.targetRadius] as number;
        this.data[out + 9] = id;
        this.data[out + 10] = i - first;
        this.data[out + 11] = this.count - first;
      }
    }
  }

  private start(): void {
    const out = this.count++ * STREAM_FLOATS;
    const p = this.place;
    rotate(p, 3, this.piece, this.data, out);
    // Not a loop: in a loop V8 boxes a number per builder and frame here.
    this.data[out] = (this.data[out] as number) + (p[0] as number);
    this.data[out + 1] = (this.data[out + 1] as number) + (p[1] as number);
    this.data[out + 2] = (this.data[out + 2] as number) + (p[2] as number);
  }
}
