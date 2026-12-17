// Reads and writes a render interface record's fields by name, with the
// offsets and types the definition gives (render-interface.generated.ts): for
// code that writes blocks the way the engine side does (test writers, tools),
// so that it holds no offsets of its own. Little-endian, like the block.
import { fixedString } from "./records.ts";
import { FieldTypes, Records } from "./render-interface.generated.ts";

export type RecordName = keyof typeof Records;
export type FieldValue =
  | number
  | bigint
  | string
  | readonly number[]
  | readonly string[]
  | Values[];
export interface Values {
  [field: string]: FieldValue;
}

type Scalar = "u8" | "u16" | "u32" | "u64" | "i16" | "i32" | "i64" | "f32";

const SCALAR_BYTES: Record<Scalar, number> = {
  u8: 1,
  u16: 2,
  i16: 2,
  u32: 4,
  i32: 4,
  f32: 4,
  u64: 8,
  i64: 8,
};

const SET: Record<Scalar, (view: DataView, at: number, value: number | bigint) => void> = {
  u8: (v, at, x) => v.setUint8(at, Number(x)),
  u16: (v, at, x) => v.setUint16(at, Number(x), true),
  i16: (v, at, x) => v.setInt16(at, Number(x), true),
  u32: (v, at, x) => v.setUint32(at, Number(x), true),
  i32: (v, at, x) => v.setInt32(at, Number(x), true),
  f32: (v, at, x) => v.setFloat32(at, Number(x), true),
  u64: (v, at, x) => v.setBigUint64(at, BigInt(x), true),
  i64: (v, at, x) => v.setBigInt64(at, BigInt(x), true),
};

const GET: Record<Scalar, (view: DataView, at: number) => number | bigint> = {
  u8: (v, at) => v.getUint8(at),
  u16: (v, at) => v.getUint16(at, true),
  i16: (v, at) => v.getInt16(at, true),
  u32: (v, at) => v.getUint32(at, true),
  i32: (v, at) => v.getInt32(at, true),
  f32: (v, at) => v.getFloat32(at, true),
  u64: (v, at) => v.getBigUint64(at, true),
  i64: (v, at) => v.getBigInt64(at, true),
};

const encoder = new TextEncoder();

function offsets(record: RecordName): Record<string, number> {
  return Records[record] as Record<string, number>;
}

function typeOf(record: RecordName, field: string): string {
  const type = (FieldTypes[record] as Record<string, string>)[field];
  if (!type) throw new Error(`${record} has no field ${field}`);
  return type;
}

/** A NUL-padded UTF-8 string, cut to the field's length minus one (as the engine side's CopyString). */
function writeString(view: DataView, at: number, length: number, value: string): void {
  const field = new Uint8Array(view.buffer, view.byteOffset + at, length);
  field.fill(0);
  field.set(encoder.encode(value).subarray(0, length - 1));
}

function writeField(
  view: DataView,
  at: number,
  record: RecordName,
  field: string,
  value: FieldValue,
) {
  const type = typeOf(record, field);
  const each = (Array.isArray(value) ? value : [value]).entries();
  if (type === "char") {
    const length = offsets(record)[`${field}Bytes`] as number;
    for (const [i, s] of each) writeString(view, at + i * length, length, s as string);
  } else if (type in Records) {
    const inner = type as RecordName;
    for (const [i, v] of each) writeRecord(view, at + i * Records[inner].bytes, inner, v as Values);
  } else {
    const scalar = type as Scalar;
    for (const [i, v] of each) SET[scalar](view, at + i * SCALAR_BYTES[scalar], v as number);
  }
}

/** Writes the given fields of a record at byte `at` of `view`; other bytes stay as they are. */
export function writeRecord(view: DataView, at: number, record: RecordName, values: Values): void {
  for (const [field, value] of Object.entries(values))
    writeField(view, at + (offsets(record)[field] as number), record, field, value);
}

/** One field: a number (or bigint) or a string; `count` values of it as an array. */
export function readField(
  view: DataView,
  at: number,
  record: RecordName,
  field: string,
  count = 1,
): FieldValue {
  const type = typeOf(record, field);
  const start = at + (offsets(record)[field] as number);
  if (type === "char") {
    const length = offsets(record)[`${field}Bytes`] as number;
    const bytes = new Uint8Array(view.buffer, view.byteOffset);
    const strings = Array.from({ length: count }, (_, i) =>
      fixedString(bytes, start + i * length, length),
    );
    return count === 1 ? (strings[0] as string) : strings;
  }
  if (type in Records) throw new Error(`${record}.${field} is a record: read its fields`);
  const scalar = type as Scalar;
  const values = Array.from({ length: count }, (_, i) =>
    Number(GET[scalar](view, start + i * SCALAR_BYTES[scalar])),
  );
  return count === 1 ? (values[0] as number) : values;
}
