// The units of a chunk. A row is a unit's life in it: which unit, of what type, from which frame to
// which; its values in its first frame; and what changes after. Rows are sorted by type, so alike
// units lie together. Places and angles change nearly every frame a unit moves, by nearly the same
// amount: what is stored of a change is how it differs from the change in the frame before (0 when
// there was none).
import {
  Flags,
  FRACTION_SCALE,
  ORIENTATION_SCALE,
  UnitRecord,
} from "../../../scene/dist/interface.js";
import type { ColumnReader } from "./columns.ts";
import { quaternionOf } from "./heading.ts";
import { atMost, MAX_ENTRIES } from "./limits.ts";
import { LogReader } from "./log.ts";
import { SteadyReader } from "./steady.ts";

/** By their bits in `unit.move.fields` and `unit.condition.fields`: these lists only grow. */
export const MOVE = ["x", "y", "z", "heading", "tiltX", "tiltZ"];
export const CONDITION = ["health", "built"];
const HEADING = MOVE.indexOf("heading");

/** Yes or no and seldom another: each a column of first values and a log, here a flag. */
export const STATES = Object.entries({
  unfinished: Flags.BeingBuilt,
  stunned: Flags.Stunned,
  cloaked: Flags.Cloaked,
});

const WORDS = UnitRecord.bytes / 4;
const W = {
  packed: UnitRecord.unitDefId / 4, // type, team << 16, flags << 24
  place: UnitRecord.x / 4,
  orientation: UnitRecord.orientation / 4,
  fractions: UnitRecord.health / 4, // health, built << 16
};
const FLAG_SHIFT = 24;
const TEAM_SHIFT = 16;

export class UnitsReader {
  readonly count: number; // rows
  readonly ids: Uint32Array;
  readonly types: Uint32Array;
  /** The frame of a unit's first record in the chunk and the one after its last. */
  readonly from: Int16Array;
  readonly to: Int16Array;
  private readonly fresh: Uint8Array; // made in its first frame here
  private readonly dies: Uint8Array;
  private readonly records: Uint32Array;
  private readonly floats: Float32Array;
  private readonly move: SteadyReader;
  private readonly condition: SteadyReader;
  private readonly teams: LogReader;
  private readonly states: { flag: number; log: LogReader }[];

  constructor(c: ColumnReader, frames: number) {
    this.ids = c.values("unit.id");
    this.count = atMost(MAX_ENTRIES, this.ids.length, "units in a chunk");
    this.types = c.filled("unit.type", this.count);
    const [made, gone] = [c.filled("unit.made", this.count), c.filled("unit.gone", this.count)];
    this.from = Int16Array.from(made, (v) => Math.max(0, v - 1));
    this.to = Int16Array.from(gone, (v) => (v === 0 ? frames : v));
    this.fresh = Uint8Array.from(made, (v) => (v === 0 ? 0 : 1));
    this.dies = Uint8Array.from(gone, (v) => (v === 0 ? 0 : 1));
    this.records = new Uint32Array(this.count * WORDS);
    this.floats = new Float32Array(this.records.buffer);
    this.move = new SteadyReader(c, "unit", "move", MOVE, this.count);
    this.condition = new SteadyReader(c, "unit", "condition", CONDITION, this.count);
    this.teams = new LogReader(c, "unit.team");
    this.states = STATES.map(([name, flag]) => ({ flag, log: new LogReader(c, `unit.${name}`) }));
    this.start(c.filled("unit.team", this.count));
    for (const [name, flag] of STATES)
      c.values(`unit.${name}`).forEach((on, row) => {
        this.setFlag(row, flag, on);
      });
  }

  private start(teams: Uint32Array): void {
    for (let row = 0; row < this.count; row++) {
      this.records[row * WORDS] = this.ids[row] as number;
      this.records[row * WORDS + W.packed] =
        ((this.types[row] as number) | ((teams[row] as number) << TEAM_SHIFT)) >>> 0;
      this.placeAt(row);
      this.conditionAt(row);
    }
  }

  /** Goes on to frame `t`, the one after the last (0 at first). */
  next(t: number): void {
    this.move.next(t, (row) => this.placeAt(row));
    this.condition.next(t, (row) => this.conditionAt(row));
    this.teams.upTo(t, (row, team) => this.setBits(row, 0xff << TEAM_SHIFT, team << TEAM_SHIFT));
    for (const { flag, log } of this.states) log.upTo(t, (row, on) => this.setFlag(row, flag, on));
  }

  isAlive(row: number, t: number): boolean {
    return t >= (this.from[row] as number) && t < (this.to[row] as number);
  }

  /** Whether frame `t` has the row's last record, its unit dying. */
  diesIn(row: number, t: number): boolean {
    return this.dies[row] === 1 && t === (this.to[row] as number) - 1;
  }

  alive(t: number): number {
    let n = 0;
    for (let row = 0; row < this.count; row++) if (this.isAlive(row, t)) n++;
    return n;
  }

  /** The records of the units alive in frame `t` (the frame read last), into `out`. */
  write(t: number, out: Uint32Array): void {
    let at = 0;
    for (let row = 0; row < this.count; row++) {
      if (!this.isAlive(row, t)) continue;
      const from = row * WORDS;
      for (let k = 0; k < WORDS; k++) out[at + k] = this.records[from + k] as number;
      out[at + W.packed] = ((out[at + W.packed] as number) | this.passing(row, t)) >>> 0;
      at += WORDS;
    }
  }

  /** The flags a unit has in its first and in its last frame. */
  private passing(row: number, t: number): number {
    const created = this.fresh[row] === 1 && t === this.from[row] ? Flags.Created : 0;
    return (created | (this.diesIn(row, t) ? Flags.Destroyed : 0)) << FLAG_SHIFT;
  }

  private setFlag(row: number, flag: number, on: number): void {
    this.setBits(row, flag << FLAG_SHIFT, on ? flag << FLAG_SHIFT : 0);
  }

  private setBits(row: number, mask: number, bits: number): void {
    const at = row * WORDS + W.packed;
    this.records[at] = (((this.records[at] as number) & ~mask) | bits) >>> 0;
  }

  private placeAt(row: number): void {
    const at = row * WORDS;
    for (let k = 0; k < 3; k++) this.floats[at + W.place + k] = this.move.of(k, row);
    const q = quaternionOf([
      this.move.of(HEADING, row),
      this.move.of(HEADING + 1, row),
      this.move.of(HEADING + 2, row),
    ]);
    const part = (k: number) => Math.round((q[k] as number) * ORIENTATION_SCALE) & 0xffff;
    this.records[at + W.orientation] = (part(0) | (part(1) << 16)) >>> 0;
    this.records[at + W.orientation + 1] = (part(2) | (part(3) << 16)) >>> 0;
  }

  private conditionAt(row: number): void {
    const part = (k: number) =>
      Math.min(FRACTION_SCALE, Math.round(this.condition.of(k, row) * FRACTION_SCALE));
    this.records[row * WORDS + W.fractions] = (part(0) | (part(1) << 16)) >>> 0;
  }
}
