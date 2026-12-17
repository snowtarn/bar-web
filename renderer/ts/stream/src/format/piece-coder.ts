// Piece records in the stored format, both ways: the adapter between
// the render interface's 16-byte piece record (translation as three
// signed 16-bit values in 1/16 elmo, three angles in 1/65536 of a turn, flags)
// and per-field columns. Frame by frame only the units whose pieces the engine
// wrote are listed; each piece's values are quantised and stored when they
// changed, as their residual from the prediction (the piece's last value plus
// its last step, as long as the unit's pieces were written in the frame
// before), by unit for the whole segment (segment-series.ts).
import type { PieceUpdate } from "./chunk.ts";
import type { ColumnSink, ColumnSource } from "./chunk-columns.ts";
import { type PlaneCursor, unzigzag, zigzag } from "./columns.ts";
import { encodeComponent, Predictor } from "./predictor.ts";
import {
  angle16,
  deadZoneOf,
  type Quantisation,
  type Quantiser,
  signed16,
  unresidual,
} from "./quantise.ts";
import { SeriesReader, SeriesWriter } from "./segment-series.ts";

export const PIECE_WORDS = 4; // the record this coder knows
const VALUES = 6; // tx, ty, tz, rx, ry, rz
const COMPS = VALUES + 1; // and the flags
const COLUMNS = [
  "piece.offset",
  "piece.offset",
  "piece.offset",
  "piece.angle",
  "piece.angle",
  "piece.angle",
  "piece.flags",
];
const columnOf = (comp: number) => COLUMNS[comp % COMPS] as string;

// A unit's pieces as both sides hold them.
class UnitPieces {
  readonly countDef: number;
  readonly count: number;
  readonly values: Predictor; // one entity, six components per piece
  readonly flags: Uint32Array;
  readonly records: Uint32Array; // the decoder's: the records as held, kept up to date
  lastListed = Number.NaN;
  entryFrame = 0; // the frame the engine wrote the records in

  constructor(countDef: number) {
    this.countDef = countDef;
    this.count = countDef & 0xffff;
    this.values = new Predictor(this.count * VALUES, 1);
    this.flags = new Uint32Array(this.count);
    this.records = new Uint32Array(this.count * PIECE_WORDS);
  }

  // Sets component k (0 to 5) of record i to a 16-bit value.
  setHalf(i: number, k: number, half: number): void {
    const at = i * PIECE_WORDS + (k >> 1);
    const shift = (k & 1) * 16;
    const word = this.records[at] as number;
    this.records[at] = ((word & ~(0xffff << shift)) | ((half & 0xffff) << shift)) >>> 0;
  }

  // Steps are only predicted for pieces written in consecutive frames.
  listed(frame: number, entryFrame: number): void {
    if (this.lastListed !== frame - 1) this.values.still(0);
    this.lastListed = frame;
    this.entryFrame = entryFrame;
  }
}

// A piece record's value `k` of its six (tx, ty, tz, rx, ry, rz: 16-bit halves, low first).
function pieceValue(records: Uint32Array, i: number, k: number): number {
  const w = records[i * PIECE_WORDS + (k >> 1)] as number;
  return (k & 1) === 0 ? w & 0xffff : w >>> 16;
}

class PieceCoder {
  protected readonly units = new Map<number, UnitPieces>();
  private readonly quantisers: Quantiser[];
  private readonly zones: number[];

  constructor(quantisation: Quantisation) {
    const offset = signed16(quantisation.pieceOffsetDrop);
    const angle = angle16(quantisation.pieceAngleDrop);
    const zo = deadZoneOf(quantisation, "pieceOffset");
    const za = deadZoneOf(quantisation, "pieceAngle");
    this.quantisers = [offset, offset, offset, angle, angle, angle];
    this.zones = [zo, zo, zo, za, za, za];
  }

  protected q(k: number): Quantiser {
    return this.quantisers[k] as Quantiser;
  }

  protected zone(k: number): number {
    return this.zones[k] as number;
  }

  // The unit's state for `countDef`: kept, or new when the layout changed.
  protected unitFor(id: number, countDef: number): UnitPieces {
    const old = this.units.get(id);
    if (old && old.countDef === countDef) return old;
    const unit = new UnitPieces(countDef);
    this.units.set(id, unit);
    return unit;
  }
}

export class PieceEncoder extends PieceCoder {
  private readonly series = new SeriesWriter("piece", columnOf);

  // The units whose pieces were written in frame `frame` (frame `t` of the segment).
  encode(updates: PieceUpdate[], frame: number, t: number, cols: ColumnSink): void {
    cols.count(updates.length);
    for (const p of updates) this.unit(p, frame, t, cols);
  }

  endSegment(cols: ColumnSink): void {
    this.series.flush(cols);
  }

  private unit(p: PieceUpdate, frame: number, t: number, cols: ColumnSink): void {
    const known = this.units.get(p.id);
    const fresh = known?.countDef !== p.countDef;
    const unit = this.unitFor(p.id, p.countDef);
    unit.listed(frame, p.entryFrame);
    cols.push("piece.id", p.id);
    cols.push("piece.meta", fresh ? 1 : 0);
    if (fresh) cols.push("piece.countDef", p.countDef);
    cols.push("piece.entry", zigzag(frame - p.entryFrame));
    for (let i = 0; i < unit.count; i++) this.piece(unit, p, i, t);
    unit.values.markKnown(0);
  }

  private piece(unit: UnitPieces, p: PieceUpdate, i: number, t: number): void {
    for (let k = 0; k < VALUES; k++) {
      const q = this.q(k);
      const value = q.toInt(pieceValue(p.records, i, k));
      const r = encodeComponent(unit.values, q, 0, i * VALUES + k, value, this.zone(k));
      if (r !== null) this.series.put(p.id, i * COMPS + k, t, zigzag(r));
    }
    const flags = p.records[i * PIECE_WORDS + 3] as number;
    if (flags !== unit.flags[i]) this.series.put(p.id, i * COMPS + VALUES, t, flags);
    unit.flags[i] = flags;
  }
}

// The columns of a segment the decoder reads unit by unit, looked up once.
interface UnitColumns {
  id: PlaneCursor;
  meta: PlaneCursor;
  countDef: PlaneCursor;
  entry: PlaneCursor;
}

// A unit's values stored in a frame, as read and as decoded.
interface Scratch {
  comps: Int32Array;
  stored: Uint32Array;
  decoded: Float64Array;
}

const newScratch = (n: number): Scratch => ({
  comps: new Int32Array(n),
  stored: new Uint32Array(n),
  decoded: new Float64Array(n),
});

export class PieceDecoder extends PieceCoder {
  private series: SeriesReader | null = null;
  private columns: UnitColumns | null = null;
  private room = newScratch(256);

  beginSegment(cols: ColumnSource): void {
    this.series = new SeriesReader(cols, "piece", columnOf);
    this.columns = {
      id: cols.column("piece.id"),
      meta: cols.column("piece.meta"),
      countDef: cols.column("piece.countDef"),
      entry: cols.column("piece.entry"),
    };
  }

  // The units whose pieces were written in frame `frame` (frame `t` of the segment).
  // `words` makes the arrays of the records (a new array by default).
  decode(
    frame: number,
    t: number,
    cols: ColumnSource,
    words: (n: number) => Uint32Array = (n) => new Uint32Array(n),
  ): PieceUpdate[] {
    const n = cols.count();
    const out: PieceUpdate[] = [];
    for (let u = 0; u < n; u++) out.push(this.unit(frame, t, words));
    return out;
  }

  // Every unit's pieces as held now, for a reader that starts here (a seek).
  held(): PieceUpdate[] {
    return [...this.units].map(([id, unit]) => ({
      id,
      countDef: unit.countDef,
      entryFrame: unit.entryFrame,
      records: unit.records.slice(),
    }));
  }

  private unit(frame: number, t: number, words: (n: number) => Uint32Array): PieceUpdate {
    const c = this.columns as UnitColumns;
    const id = c.id.next();
    const fresh = c.meta.next() === 1;
    const countDef = fresh ? c.countDef.next() : (this.units.get(id)?.countDef ?? 0);
    const entryFrame = frame - unzigzag(c.entry.next());
    const unit = this.unitFor(id, countDef);
    unit.listed(frame, entryFrame);
    if ((this.series as SeriesReader).begin(id, t)) this.pieces(unit, t);
    else unit.values.still(0); // nothing stored: every value as held, none moving on
    unit.values.markKnown(0);
    const records = words(unit.records.length);
    records.set(unit.records);
    return { id, countDef, entryFrame, records };
  }

  // The unit's pieces from what it stored in frame `t` and their predictions:
  // each value stored is its prediction (the value held plus its last step)
  // plus the residual; a value not stored stays as held and stops moving on.
  private pieces(unit: UnitPieces, t: number): void {
    const series = this.series as SeriesReader;
    const s = this.scratch(series.entries);
    const n = series.storedAt(t, s.comps, s.stored);
    const values = unit.values;
    for (let j = 0; j < n; j++) {
      const comp = s.comps[j] as number;
      const k = comp % COMPS;
      if (k === VALUES) continue;
      const at = ((comp - k) / COMPS) * VALUES + k;
      s.decoded[j] = unresidual(this.q(k), values.predict(0, at), unzigzag(s.stored[j] as number));
    }
    values.still(0);
    for (let j = 0; j < n; j++) {
      const comp = s.comps[j] as number;
      const k = comp % COMPS;
      const i = (comp - k) / COMPS;
      if (k === VALUES) {
        unit.records[i * PIECE_WORDS + 3] = s.stored[j] as number;
        continue;
      }
      const value = s.decoded[j] as number;
      values.hold(0, i * VALUES + k, value);
      unit.setHalf(i, k, this.q(k).fromInt(value));
    }
  }

  // Room for `n` stored values (grown as needed, kept).
  private scratch(n: number): Scratch {
    if (this.room.comps.length < n) this.room = newScratch(Math.max(n, 2 * this.room.comps.length));
    return this.room;
  }
}
