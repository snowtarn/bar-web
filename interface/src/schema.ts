// The vocabulary of the render interface's definition (definition/): records
// of fixed-size fields, constants, flag sets, enumerations, and the block's
// dimensions and regions. Plain data, so that every generator reads the same
// thing.

/** A field's scalar type: little-endian, naturally aligned. `char` is a byte of a UTF-8 string. */
export type Scalar = "u8" | "u16" | "u32" | "u64" | "i8" | "i16" | "i32" | "i64" | "f32" | "char";

/** A constant's type: a scalar, or C++'s `std::size_t` and `int` for sizes and frame counts. */
export type ConstantType = Exclude<Scalar, "char"> | "size" | "int";

/** An array dimension: a number, or the name of a constant that holds it. */
export type Count = number | string;

export interface Field {
  /** One name; several for a group such as `x, y, z` (one entry each, in order). */
  names: string[];
  /** A scalar, or the name of a record (an embedded record or array of records). */
  type: Scalar | string;
  /** Array dimensions, outermost first; none for a single value. */
  count: Count[];
  /** Space nobody reads or writes (0); a reader skips it. */
  reserved: boolean;
  /** The flag set whose bits the field holds (its bits are listed in the documentation). */
  flags?: string;
  /** What the field means (Markdown, one paragraph). */
  doc: string;
}

export interface RecordItem {
  kind: "record";
  name: string;
  /** Its size: the fields must fill it exactly, without implicit padding. */
  bytes: number;
  doc: string;
  fields: Field[];
}

export interface ConstantItem {
  kind: "constant";
  name: string;
  type: ConstantType;
  value: number;
  doc: string;
}

export interface Member {
  name: string;
  value: number;
  doc: string;
}

/**
 * Bits of a flags field. The TypeScript name is `name` with members as given
 * (`DefFlags.ModelKnown`); C++ has one constant per member, `prefix` and the
 * member in upper case (`DEF_MODEL_KNOWN`).
 */
export interface FlagsItem {
  kind: "flags";
  name: string;
  prefix: string;
  type: Exclude<Scalar, "char">;
  doc: string;
  members: Member[];
}

/** An enumeration: a C++ `enum class` named `name`, in TypeScript an object named `ts`. */
export interface EnumItem {
  kind: "enum";
  name: string;
  ts: string;
  type: Exclude<Scalar, "char">;
  doc: string;
  members: Member[];
}

/** A topic's heading in the generated code: what follows, up to the next one. */
export interface SectionItem {
  kind: "section";
  title: string;
  doc: string;
}

export type Item = RecordItem | ConstantItem | FlagsItem | EnumItem | SectionItem;

/** A size of the block, chosen when it is made: a member of C++'s `Dimensions`. */
export interface Dimension {
  name: string;
  type: "u32" | "f32";
  doc: string;
}

/** How a recording copies a region, besides the regions the recorder copies by rules of their own. */
export type Recording = "table" | "once" | "sequence";

/**
 * A region of the block. Regions lie in the order they are defined, each where
 * the one before it ends, moved up to a multiple of `REGION_ALIGNMENT` unless
 * it is packed. Its bytes: `head`, then `count` elements; `copies` times, each
 * copy aligned. The header's `<name>Offset`, where it has one, says where it is.
 */
export interface Region {
  name: string;
  /** The record it begins with. */
  head?: string;
  /** What it holds `count` of after its head: a scalar or a record. */
  element?: Scalar | string;
  /** Factors of the element count: numbers, constants or dimensions. */
  count: Count[];
  /** Copies of the region (a number or a constant), each aligned; one if none. */
  copies?: Count;
  packed: boolean;
  /**
   * In a recording: `table` (a table header and records: whole in the first
   * frame and whenever its sequence changes), `once` (its head, in the first
   * frame) or `sequence` (head and records, whenever its sequence changes).
   */
  recording?: Recording;
  doc: string;
}

export interface Definition {
  /** The block's layout version (the header's `version`; recorded). */
  layoutVersion: number;
  /** The live version (the locator's `version`; never recorded). */
  liveVersion: number;
  items: Item[];
  dimensions: Dimension[];
  /** In the order they lie in the block, after the header. */
  regions: Region[];
}

// ---- helpers that keep the definition short ----

export interface FieldOptions {
  count?: Count | Count[];
  flags?: string;
}

function field(type: Scalar | string, names: string, doc = "", options: FieldOptions = {}): Field {
  const count = options.count === undefined ? [] : [options.count].flat();
  return {
    names: names.split(",").map((n) => n.trim()),
    type,
    count,
    reserved: false,
    ...(options.flags ? { flags: options.flags } : {}),
    doc,
  };
}

type FieldMaker = (names: string, doc?: string, options?: FieldOptions) => Field;
const maker =
  (type: Scalar): FieldMaker =>
  (names, doc, options) =>
    field(type, names, doc, options);

export const u8 = maker("u8");
export const u16 = maker("u16");
export const u32 = maker("u32");
export const u64 = maker("u64");
export const i16 = maker("i16");
export const i32 = maker("i32");
export const i64 = maker("i64");
export const f32 = maker("f32");

/** A NUL-padded UTF-8 string of `bytes` bytes (an array of them with `options.count`). */
export function char(names: string, bytes: Count, doc = "", options: FieldOptions = {}): Field {
  const outer = options.count === undefined ? [] : [options.count].flat();
  return { ...field("char", names, doc, options), count: [...outer, bytes] };
}

/** An embedded record, or an array of them. */
export function embed(record: string, names: string, doc = "", options: FieldOptions = {}): Field {
  return field(record, names, doc, options);
}

/** Unused space: `words` 32-bit words (or `count` values of `type`) named `name`. */
export function reserved(count: Count, name = "reserved", type: Scalar = "u32", doc = ""): Field {
  const counted = count === 1 ? [] : [count];
  return { ...field(type, name, doc), count: counted, reserved: true };
}

export function record(name: string, bytes: number, doc: string, fields: Field[]): RecordItem {
  return { kind: "record", name, bytes, doc, fields };
}

export function constant(name: string, type: ConstantType, value: number, doc = ""): ConstantItem {
  return { kind: "constant", name, type, value, doc };
}

/** `[name, value, doc?]` per member. */
export type MemberRow = [string, number, string?];

function members(rows: MemberRow[]): Member[] {
  return rows.map(([name, value, doc = ""]) => ({ name, value, doc }));
}

export function flags(
  name: string,
  prefix: string,
  type: FlagsItem["type"],
  doc: string,
  rows: MemberRow[],
): FlagsItem {
  return { kind: "flags", name, prefix, type, doc, members: members(rows) };
}

export function enumeration(
  name: string,
  ts: string,
  type: EnumItem["type"],
  doc: string,
  rows: MemberRow[],
): EnumItem {
  return { kind: "enum", name, ts, type, doc, members: members(rows) };
}

export function section(title: string, doc = ""): SectionItem {
  return { kind: "section", title, doc };
}

export function dimension(name: string, type: Dimension["type"], doc: string): Dimension {
  return { name, type, doc };
}

export interface RegionShape {
  head?: string;
  element?: Scalar | string;
  count?: Count[];
  copies?: Count;
  packed?: boolean;
  recording?: Recording;
}

export function region(name: string, doc: string, shape: RegionShape): Region {
  const { count = [], packed = false, ...rest } = shape;
  return { name, ...rest, count, packed, doc };
}
