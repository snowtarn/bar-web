// Named columns, the only thing a file of a recording holds. What a name means is written once and
// for good (docs/recorded-stream-7.md); the recording's index lists the columns it uses with how each
// is stored (its schema), and a file refers to them by their place in that list. So a reader takes
// the columns it knows by name and passes over the others, and new data is a new name.
//
// A file is columns one after the other: place in the schema, count of values, bytes, the bytes.
import { ByteSink, ByteSource } from "../format/bytes.ts";
import { decodeValues, type Encoding, encodeValues, isKnownEncoding } from "./encodings.ts";
import { atMost, MAX_VALUES } from "./limits.ts";

export interface ColumnInfo {
  name: string;
  encoding: string; // encodings.ts
  step?: number; // the values are whole numbers of this step (none: 32 bits as they are)
  needed?: boolean; // a reader that does not know the column must not play the recording
}

/** How a writer stores a column: the schema's entry, and where in the file. */
export interface ColumnPlan {
  encoding: Encoding;
  group: number; // columns of a kind lie together, for they compress best so: the lowest first
  step?: number;
  needed?: boolean;
}

export type PlanOf = (name: string) => ColumnPlan;

/** The recording's list of columns, as its writer makes it. */
export class SchemaWriter {
  readonly columns: ColumnInfo[] = [];
  private readonly places = new Map<string, number>();

  placeOf(c: ColumnInfo): number {
    const key = JSON.stringify([c.name, c.encoding, c.step]);
    const known = this.places.get(key);
    if (known !== undefined) return known;
    this.places.set(key, this.columns.length);
    return this.columns.push(c) - 1;
  }
}

interface Packed {
  group: number;
  place: number; // in the schema
  count: number;
  bytes: Uint8Array;
}

/** The columns of one file, collected and then written. */
export class ColumnWriter {
  private readonly schema: SchemaWriter;
  private readonly planOf: PlanOf;
  private readonly stored = new Map<string, Packed>();

  constructor(schema: SchemaWriter, planOf: PlanOf) {
    this.schema = schema;
    this.planOf = planOf;
  }

  /** Whole numbers, or 32 bits as they are. A column without values is not stored. */
  put(name: string, values: ArrayLike<number>): void {
    if (values.length === 0) return;
    const { group, ...info } = this.planOf(name);
    this.store(group, { name, ...info }, Uint32Array.from(values));
  }

  /** Numbers given as 32-bit floats, in steps where the column has them and they fit. */
  putFloats(name: string, values: Float32Array): void {
    if (values.length === 0) return;
    const { group, step, ...info } = this.planOf(name);
    if (step && values.every((v) => Math.abs(v) < 2 ** 30 * step))
      this.store(
        group,
        { name, ...info, step },
        Uint32Array.from(values, (v) => Math.round(v / step)),
      );
    else
      this.store(
        group,
        { name, ...info, encoding: "planes" },
        new Uint32Array(values.buffer, values.byteOffset, values.length),
      );
  }

  private store(group: number, info: ColumnInfo, values: Uint32Array): void {
    if (this.stored.has(info.name)) throw new Error(`two columns ${info.name} in a file`);
    const bytes = encodeValues(info.encoding as Encoding, values);
    const place = this.schema.placeOf(info);
    this.stored.set(info.name, { group, place, count: values.length, bytes });
  }

  /** The file's bytes. */
  finish(): Uint8Array {
    const file = new ByteSink();
    for (const c of [...this.stored.values()].sort((a, b) => a.group - b.group)) {
      file.varint(c.place);
      file.varint(c.count);
      file.raw(c.bytes);
    }
    return file.bytes();
  }
}

interface Stored {
  info: ColumnInfo;
  count: number;
  bytes: Uint8Array;
}

const NONE = new Uint32Array(0);

/** The columns of one file, decoded when they are asked for. */
export class ColumnReader {
  private readonly stored = new Map<string, Stored>();

  constructor(schema: ColumnInfo[], file: Uint8Array) {
    const source = new ByteSource(file);
    let values = 0;
    while (!source.done) {
      const info = schema[source.varint()];
      const count = source.varint();
      values = atMost(MAX_VALUES, values + count, "values in a file");
      const bytes = source.raw();
      if (info && isKnownEncoding(info.encoding))
        this.stored.set(info.name, { info, count, bytes });
    }
  }

  has(name: string): boolean {
    return this.stored.has(name);
  }

  /** The values as stored; none for a column that is not there. */
  values(name: string): Uint32Array {
    const s = this.stored.get(name);
    return s ? decodeValues(s.info.encoding, s.bytes, s.count) : NONE;
  }

  /** The same as signed numbers. */
  whole(name: string): Int32Array {
    const v = this.values(name);
    return new Int32Array(v.buffer, v.byteOffset, v.length);
  }

  /** `count` values: what a column that is not there says of each row is `missing`. */
  filled(name: string, count: number, missing = 0): Uint32Array {
    if (!this.has(name)) return new Uint32Array(count).fill(missing);
    const values = this.values(name);
    if (values.length !== count)
      throw new Error(`${values.length} values of ${name} for ${count} rows`);
    return values;
  }

  /** What one step of the column is worth (1 where it has none). */
  stepOf(name: string): number {
    return this.stored.get(name)?.info.step ?? 1;
  }

  /** The values as 32-bit floats. */
  floats(name: string): Float32Array {
    const s = this.stored.get(name);
    const v = this.values(name);
    const step = s?.info.step;
    if (step === undefined) return new Float32Array(v.buffer, v.byteOffset, v.length);
    return Float32Array.from(v, (n) => (n | 0) * step);
  }
}

/** The columns marked `needed` that this player reads. None has been marked yet. */
const NEEDED: readonly string[] = [];

/** A column the player would have to know to play the recording, and does not: the site was updated. */
export function strangeColumn(schema: ColumnInfo[], known = NEEDED): string | undefined {
  return schema.find((c) => c?.needed && !(known.includes(c.name) && isKnownEncoding(c.encoding)))
    ?.name;
}
