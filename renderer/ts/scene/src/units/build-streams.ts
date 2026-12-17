// The nano streams of the builders at work (the interface's builder list):
// per builder, where its stream starts (its first nano piece, placed with the
// unit's interpolated position and orientation and the piece's model-space
// transform; the unit's middle when its nano pieces are not known), where it
// goes (the target's middle, or the place terraformed), the action and the
// target's radius. The shader (BUILD_SHADER) makes the particles.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import type { BuilderCopy } from "../reader/interface-reader.ts";
import { BUILDER_RECORD_WORDS, BuilderWord, NO_NANO_PIECE } from "../reader/layout.ts";

/** Floats per stream: start x y z team, target x y z action, radius 0 0 0. */
export const STREAM_FLOATS = 12;
/** Particles a stream is drawn with (instances of the build pass per stream). */
export const STREAM_PARTICLES = 16;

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

  /** Makes room for `slots` streams (one per builder at work). */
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
      const out = this.count++ * STREAM_FLOATS;
      this.startOf(
        id,
        w[at + BuilderWord.nanoPieces] as number,
        (packed >>> 16) & 0xff,
        units,
        alpha,
        out,
      );
      this.data[out + 3] = packed >>> 24;
      for (let k = 0; k < 3; k++) this.data[out + 4 + k] = f[at + BuilderWord.target + k] as number;
      this.data[out + 7] = packed & 0xff;
      this.data[out + 8] = f[at + BuilderWord.targetRadius] as number;
    }
  }

  // The stream's start: the first nano piece in the world, else the unit's middle.
  private startOf(
    id: number,
    nano: number,
    nanoCount: number,
    units: StreamUnits,
    alpha: number,
    out: number,
  ): void {
    const p = this.place;
    const first = nano & 0xff;
    const known =
      nanoCount > 0 && first !== NO_NANO_PIECE && units.pieceAt(id, first, alpha, this.piece, 0);
    if (!known) {
      this.piece[0] = 0;
      this.piece[1] = units.middle(id);
      this.piece[2] = 0;
    }
    rotate(p, this.piece, this.data, out);
    // Not a loop: in a loop V8 boxes a number per builder and frame here.
    this.data[out] = (this.data[out] as number) + (p[0] as number);
    this.data[out + 1] = (this.data[out + 1] as number) + (p[1] as number);
    this.data[out + 2] = (this.data[out + 2] as number) + (p[2] as number);
  }
}

// out[at..at+3) = q · v (q = place[3..7), a unit quaternion x y z w).
function rotate(place: Float32Array, v: Float32Array, out: Float32Array, at: number): void {
  const qx = place[3] as number;
  const qy = place[4] as number;
  const qz = place[5] as number;
  const qw = place[6] as number;
  const vx = v[0] as number;
  const vy = v[1] as number;
  const vz = v[2] as number;
  const cx = qy * vz - qz * vy;
  const cy = qz * vx - qx * vz;
  const cz = qx * vy - qy * vx;
  out[at] = vx + 2 * (qw * cx + (qy * cz - qz * cy));
  out[at + 1] = vy + 2 * (qw * cy + (qz * cx - qx * cz));
  out[at + 2] = vz + 2 * (qw * cz + (qx * cy - qy * cx));
}
