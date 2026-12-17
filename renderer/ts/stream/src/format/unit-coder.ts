// Unit records in the stored format, both ways: the adapter between
// the render interface's 32-byte unit record (id; definition, team
// and flags; position as three floats; orientation as four signed 16-bit
// components; health and build progress as 16-bit fractions) and per-field
// columns. Each field is quantised and stored only when it changed, as its
// residual from its prediction (predictor.ts); definition, team and flags as
// XOR with the old word. Frame by frame only the ids are stored; the values go
// by unit for the whole segment (segment-series.ts).
import { type ArrayPool, UNPOOLED } from "../decode/array-pool.ts";
import type { ColumnSink, ColumnSource } from "./chunk-columns.ts";
import { type PlaneCursor, unzigzag, zigzag } from "./columns.ts";
import { decodeComponent, encodeComponent, Predictor } from "./predictor.ts";
import {
  deadZoneOf,
  FLOAT_BITS,
  floatSteps,
  fraction16,
  type Quantisation,
  type Quantiser,
  signed16,
  unresidual,
} from "./quantise.ts";
import { SeriesReader, SeriesWriter } from "./segment-series.ts";

export const UNIT_WORDS = 8; // the record this coder knows
const FLAG_DESTROYED = 2 << 24; // in word 1
const FIELDS = 9; // the components after the flags: position x, y, z, orientation x, y, z, w, health, build
const FLAGS_INITIAL = 256; // units the flags table holds before it doubles

// Components, in the order they are stored: flags, x, y, z, orientation x, y, z, w, health, build.
const FLAGS = 0;
const POSITION = 1;
const COLUMNS = [
  "unit.defTeamFlags",
  "unit.x",
  "unit.y",
  "unit.z",
  "unit.q",
  "unit.q",
  "unit.q",
  "unit.q",
  "unit.health",
  "unit.build",
];
const columnOf = (comp: number) => COLUMNS[comp] as string;

interface Field {
  predictor: Predictor;
  c: number; // the predictor's component
  q: Quantiser;
  zone: number;
}

// What both sides hold of every unit seen in the chunk, and how each component is kept.
class UnitState {
  private readonly position: Predictor;
  private readonly orientation: Predictor;
  private readonly fraction: Predictor;
  private flags: Uint32Array;
  private records: Uint32Array; // the decoder's: each unit's record as last decoded
  private readonly pool: ArrayPool;
  readonly fields: Field[]; // by component, from POSITION on

  constructor(quantisation: Quantisation, pool: ArrayPool = UNPOOLED) {
    this.pool = pool;
    this.position = new Predictor(3, undefined, pool);
    this.orientation = new Predictor(4, undefined, pool);
    this.fraction = new Predictor(2, undefined, pool);
    this.flags = pool.take(Uint32Array, FLAGS_INITIAL);
    this.records = new Uint32Array(0);
    const position =
      quantisation.positionScale === 0 ? FLOAT_BITS : floatSteps(quantisation.positionScale);
    const orientation = signed16(quantisation.orientationDrop);
    const fraction = fraction16(quantisation.fractionDrop);
    const field = (predictor: Predictor, c: number, q: Quantiser, zone: number) => ({
      predictor,
      c,
      q,
      zone,
    });
    const zp = deadZoneOf(quantisation, "position");
    const zo = deadZoneOf(quantisation, "orientation");
    const zf = deadZoneOf(quantisation, "fraction");
    this.fields = [
      ...[0, 1, 2].map((c) => field(this.position, c, position, zp)),
      ...[0, 1, 2, 3].map((c) => field(this.orientation, c, orientation, zo)),
      field(this.fraction, 0, fraction, zf),
      field(this.fraction, 1, fraction, zf),
    ];
  }

  isKnown(id: number): boolean {
    return this.position.isKnown(id);
  }

  flagsOf(id: number): number {
    return this.flags[id] ?? 0;
  }

  setFlags(id: number, word: number): void {
    if (id >= this.flags.length) this.flags = this.grown(this.flags, id + 1);
    this.flags[id] = word;
  }

  // Keeps the record just decoded (UNIT_WORDS words of `out` from `at`).
  keepRecord(id: number, out: Uint32Array, at: number): void {
    const to = id * UNIT_WORDS;
    if (to + UNIT_WORDS > this.records.length)
      this.records = this.grown(this.records, Math.max(FLAGS_INITIAL, id + 1) * UNIT_WORDS);
    for (let k = 0; k < UNIT_WORDS; k++) this.records[to + k] = out[at + k] as number;
  }

  // A known unit that stored nothing in the frame: its record as before,
  // every component kept (its step 0), as decoding each component would leave it.
  repeat(id: number, out: Uint32Array, at: number): void {
    const from = id * UNIT_WORDS;
    for (let k = 0; k < UNIT_WORDS; k++) out[at + k] = this.records[from + k] as number;
    this.position.still(id);
    this.orientation.still(id);
    this.fraction.still(id);
  }

  // A copy of `a` from the pool, at least `n` long (doubling), `a` given back.
  private grown(a: Uint32Array, n: number): Uint32Array {
    let size = Math.max(a.length, FLAGS_INITIAL);
    while (size < n) size *= 2;
    const grown = this.pool.take(Uint32Array, size);
    grown.set(a);
    this.pool.give(a);
    return grown;
  }

  // Gives the tables back to the pool (the chunk is done).
  release(): void {
    for (const p of [this.position, this.orientation, this.fraction]) p.release();
    this.pool.give(this.flags);
    this.pool.give(this.records);
    this.flags = new Uint32Array(0);
    this.records = new Uint32Array(0);
  }

  // After a record: the unit is known, or forgotten after its last record.
  settle(id: number, flags: number): void {
    if ((flags & FLAG_DESTROYED) !== 0) {
      this.position.forget(id);
      this.orientation.forget(id);
      this.fraction.forget(id);
    } else {
      this.position.markKnown(id);
      this.orientation.markKnown(id);
      this.fraction.markKnown(id);
    }
  }
}

// The record's value of component `i` from POSITION on (a quantiser's input):
// three whole words, then six 16-bit halves (low first).
function recordValue(r: Uint32Array, i: number): number {
  if (i < 3) return r[2 + i] as number;
  const w = r[5 + ((i - 3) >> 1)] as number;
  return ((i - 3) & 1) === 0 ? w & 0xffff : w >>> 16;
}

const halves = (low: number, high: number) => ((low & 0xffff) | ((high & 0xffff) << 16)) >>> 0;

export class UnitEncoder {
  private readonly state: UnitState;
  private readonly series = new SeriesWriter("unit", columnOf);

  constructor(quantisation: Quantisation) {
    this.state = new UnitState(quantisation);
  }

  // One record of frame `t` of the segment.
  encode(record: Uint32Array, t: number, cols: ColumnSink): void {
    const id = record[0] as number;
    const s = this.state;
    cols.push("unit.id", id);
    const known = s.isKnown(id);
    const flags = record[1] as number;
    if (!known || flags !== s.flagsOf(id))
      this.series.put(id, FLAGS, t, (flags ^ (known ? s.flagsOf(id) : 0)) >>> 0);
    s.setFlags(id, flags);
    for (let i = 0; i < s.fields.length; i++) {
      const f = s.fields[i] as Field;
      const r = encodeComponent(
        f.predictor,
        f.q,
        id,
        f.c,
        f.q.toInt(recordValue(record, i)),
        f.zone,
      );
      if (r !== null) this.series.put(id, POSITION + i, t, zigzag(r));
    }
    s.settle(id, flags);
  }

  endSegment(cols: ColumnSink): void {
    this.series.flush(cols);
  }
}

export class UnitDecoder {
  private readonly state: UnitState;
  private series: SeriesReader | null = null;
  private ids: PlaneCursor | null = null; // the segment's unit.id column
  private readonly values = new Float64Array(FIELDS); // the record's components, decoded
  private readonly scratch = {
    comps: new Int32Array(FIELDS + 1),
    stored: new Uint32Array(FIELDS + 1),
    decoded: new Float64Array(FIELDS + 1),
  };

  constructor(quantisation: Quantisation, pool?: ArrayPool) {
    this.state = new UnitState(quantisation, pool);
  }

  // Gives the per-unit tables back to the pool; the decoder is not used afterwards.
  release(): void {
    this.state.release();
  }

  beginSegment(cols: ColumnSource): void {
    this.series = new SeriesReader(cols, "unit", columnOf);
    this.ids = cols.column("unit.id");
  }

  // Decodes one record of frame `t` of the segment into `out` (UNIT_WORDS words from `at`).
  decode(t: number, out: Uint32Array, at = 0): void {
    const series = this.series as SeriesReader;
    const id = (this.ids as PlaneCursor).next();
    const s = this.state;
    const stored = series.begin(id, t);
    if (s.isKnown(id)) {
      if (stored) this.changes(id, t, out, at);
      else s.repeat(id, out, at); // stored nothing (a building, a unit at rest): as before
      return;
    }
    const changed = series.take(FLAGS, t);
    const flags =
      changed === null ? s.flagsOf(id) : (changed ^ (s.isKnown(id) ? s.flagsOf(id) : 0)) >>> 0;
    s.setFlags(id, flags);
    const v = this.values;
    for (let i = 0; i < FIELDS; i++) {
      const f = s.fields[i] as Field;
      const stored = series.take(POSITION + i, t);
      v[i] = f.q.fromInt(
        decodeComponent(f.predictor, f.q, id, f.c, stored === null ? null : unzigzag(stored)),
      );
    }
    out[at] = id;
    out[at + 1] = flags;
    out[at + 2] = v[0] as number;
    out[at + 3] = v[1] as number;
    out[at + 4] = v[2] as number;
    out[at + 5] = halves(v[3] as number, v[4] as number);
    out[at + 6] = halves(v[5] as number, v[6] as number);
    out[at + 7] = halves(v[7] as number, v[8] as number);
    s.keepRecord(id, out, at);
    s.settle(id, flags);
  }

  // A known unit that stored some components in frame `t`: those are
  // decoded from their predictions, the rest stay as before (their steps 0),
  // as decoding each component in turn would leave them.
  private changes(id: number, t: number, out: Uint32Array, at: number): void {
    const s = this.state;
    const { comps, stored, decoded } = this.scratch;
    const n = (this.series as SeriesReader).storedAt(t, comps, stored);
    for (let j = 0; j < n; j++) {
      const comp = comps[j] as number;
      if (comp === FLAGS) continue;
      const f = s.fields[comp - POSITION] as Field;
      decoded[j] = unresidual(f.q, f.predictor.predict(id, f.c), unzigzag(stored[j] as number));
    }
    s.repeat(id, out, at);
    for (let j = 0; j < n; j++) {
      const comp = comps[j] as number;
      if (comp === FLAGS) {
        const flags = ((stored[j] as number) ^ s.flagsOf(id)) >>> 0;
        s.setFlags(id, flags);
        out[at + 1] = flags;
        continue;
      }
      const f = s.fields[comp - POSITION] as Field;
      f.predictor.hold(id, f.c, decoded[j] as number);
      setField(out, at, comp - POSITION, f.q.fromInt(decoded[j] as number));
    }
    s.keepRecord(id, out, at);
    s.settle(id, out[at + 1] as number);
  }
}

// Field i (POSITION's order) of the record at `at`: a word (position), else a 16-bit half.
function setField(out: Uint32Array, at: number, i: number, value: number): void {
  if (i < 3) {
    out[at + 2 + i] = value;
    return;
  }
  const word = at + 5 + ((i - 3) >> 1);
  const shift = ((i - 3) & 1) * 16;
  const w = out[word] as number;
  out[word] = ((w & ~(0xffff << shift)) | ((value & 0xffff) << shift)) >>> 0;
}
