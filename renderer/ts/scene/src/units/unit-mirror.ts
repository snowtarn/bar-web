// The renderer's copy of the units, indexed by unit id: the two latest frames it
// has seen, so that drawing can interpolate between them (positions linearly,
// orientations by nlerp) at the alpha the playback clock gives
// (playback-clock.ts). The arrays grow with the largest id seen (growth.ts);
// nothing else is allocated per frame.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import type { FrameCopy } from "../reader/interface-reader.ts";
import { Flags, FRACTION_SCALE, UNIT_RECORD_WORDS, UnitWord } from "../reader/layout.ts";
import { headingOf, nlerp, unpackOrientation } from "../reader/orientation.ts";

const STRIDE = 4; // x, y, z, heading (the orientation's, for readers that want only that)
const TURN = 4; // quaternion x, y, z, w
const NOT_SEEN = -2;

export class UnitMirror implements Growable {
  previous: Float32Array;
  current: Float32Array;
  previousTurn: Float32Array; // orientation quaternions, by id
  currentTurn: Float32Array;
  health: Float32Array; // health / maximum health, 0..1
  built: Float32Array; // build progress, 0..1 (1 once built)
  team: Uint8Array;
  def: Uint16Array; // unit definition id
  flags: Uint8Array; // the record's flags (Flags.BeingBuilt matters while drawing)
  ids: Uint32Array; // the live units, ids[0 .. count)
  count = 0;
  frame = -1;
  /** Frames between the two it holds: 1 unless the reader skipped some. */
  step = 1;
  private lastSeen: Int32Array; // frame each id was last in

  constructor(slots = MIN_SLOTS) {
    this.previous = new Float32Array(slots * STRIDE);
    this.current = new Float32Array(slots * STRIDE);
    this.previousTurn = new Float32Array(slots * TURN);
    this.currentTurn = new Float32Array(slots * TURN);
    this.health = new Float32Array(slots);
    this.built = new Float32Array(slots);
    this.team = new Uint8Array(slots);
    this.def = new Uint16Array(slots);
    this.flags = new Uint8Array(slots);
    this.ids = new Uint32Array(slots);
    this.lastSeen = new Int32Array(slots).fill(NOT_SEEN);
  }

  /** Makes room for unit ids below `slots`; what the mirror holds is kept. */
  reserve(slots: number): void {
    this.previous = grown(this.previous, slots, STRIDE);
    this.current = grown(this.current, slots, STRIDE);
    this.previousTurn = grown(this.previousTurn, slots, TURN);
    this.currentTurn = grown(this.currentTurn, slots, TURN);
    this.health = grown(this.health, slots);
    this.built = grown(this.built, slots);
    this.team = grown(this.team, slots);
    this.def = grown(this.def, slots);
    this.flags = grown(this.flags, slots);
    this.ids = grown(this.ids, slots);
    this.lastSeen = grown(this.lastSeen, slots, 1, NOT_SEEN);
  }

  // Takes a newly read frame. A unit that was in the frame before moves from its
  // position there; a new one starts where it is. Destroyed units drop out.
  apply(copy: FrameCopy): void {
    const { words } = copy;
    let count = 0;
    for (let r = 0; r < copy.unitCount; r++) {
      const w = r * UNIT_RECORD_WORDS;
      const packed = words[w + UnitWord.defTeamFlags];
      if ((packed >>> 24) & Flags.Destroyed) continue;
      const id = words[w + UnitWord.id];
      if (id >= this.team.length) continue;
      const continues = this.lastSeen[id] === this.frame;
      this.applyPlace(id, w, copy, continues);
      const healthBuild = words[w + UnitWord.healthBuild];
      this.health[id] = (healthBuild & 0xffff) / FRACTION_SCALE;
      this.built[id] = (healthBuild >>> 16) / FRACTION_SCALE;
      this.team[id] = (packed >>> 16) & 0xff;
      this.def[id] = packed & 0xffff;
      this.flags[id] = packed >>> 24;
      this.lastSeen[id] = copy.frame;
      this.ids[count++] = id;
    }
    this.count = count;
    this.step = this.frame < 0 ? 1 : Math.max(1, copy.frame - this.frame);
    this.frame = copy.frame;
  }

  // Time did not follow on (a new epoch): no unit continues from
  // where it was; each starts where the next frame applied has it.
  restart(): void {
    this.lastSeen.fill(NOT_SEEN);
    this.frame = -1;
  }

  // Position and orientation of record w: the current ones become the previous
  // (or both are the record's, for a unit not in the frame before).
  private applyPlace(id: number, w: number, copy: FrameCopy, continues: boolean): void {
    const { words, floats } = copy;
    const at = id * STRIDE;
    const turn = id * TURN;
    for (let k = 0; k < 3; k++) {
      const value = floats[w + UnitWord.x + k] as number;
      this.previous[at + k] = continues ? (this.current[at + k] as number) : value;
      this.current[at + k] = value;
    }
    if (continues)
      for (let k = 0; k < TURN; k++)
        this.previousTurn[turn + k] = this.currentTurn[turn + k] as number;
    const xy = words[w + UnitWord.orientationXY] as number;
    const zw = words[w + UnitWord.orientationZW] as number;
    unpackOrientation(xy, zw, this.currentTurn, turn);
    if (!continues)
      for (let k = 0; k < TURN; k++)
        this.previousTurn[turn + k] = this.currentTurn[turn + k] as number;
    const heading = headingOf(this.currentTurn, turn);
    this.previous[at + 3] = continues ? (this.current[at + 3] as number) : heading;
    this.current[at + 3] = heading;
  }

  // Whether unit `id` was in the latest frame applied.
  alive(id: number): boolean {
    return id < this.lastSeen.length && this.lastSeen[id] === this.frame;
  }

  // Writes x, y, z and the orientation quaternion (x, y, z, w) of unit `id`,
  // interpolated by alpha, at out[at .. at + 7].
  interpolate(id: number, alpha: number, out: Float32Array, at: number): void {
    const i = id * STRIDE;
    for (let k = 0; k < 3; k++) {
      out[at + k] = this.previous[i + k] + (this.current[i + k] - this.previous[i + k]) * alpha;
    }
    nlerp(this.previousTurn, id * TURN, this.currentTurn, id * TURN, alpha, out, at + 3);
  }
}
