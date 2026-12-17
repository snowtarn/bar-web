// Lays the definition's records out: each field's offset and size, by C's
// rules for naturally aligned fields. A record whose fields leave a gap, need
// padding, or do not fill its declared size is an error: the definition
// spells every byte out.
import type { ConstantItem, Count, Definition, Field, Item, RecordItem, Scalar } from "./schema.ts";

export const SCALAR_BYTES: Record<Scalar, number> = {
  u8: 1,
  i8: 1,
  char: 1,
  u16: 2,
  i16: 2,
  u32: 4,
  i32: 4,
  f32: 4,
  u64: 8,
  i64: 8,
};

/** A field (one of its names) where it lies in its record. */
export interface Placed {
  field: Field;
  name: string;
  offset: number;
  /** Bytes of one element (a scalar, or an embedded record). */
  elementBytes: number;
  /** Elements: the product of the field's dimensions (1 for none). */
  elements: number;
  /** Its dimensions as numbers. */
  dims: number[];
}

export interface LaidOut {
  record: RecordItem;
  fields: Placed[];
  align: number;
}

export function isScalar(type: string): type is Scalar {
  return type in SCALAR_BYTES;
}

type Named = Exclude<Item, { kind: "section" }>;

/** The definition's items of one kind, by name. */
export function byName<K extends Named["kind"]>(
  items: Item[],
  kind: K,
): Map<string, Extract<Item, { kind: K }>> {
  const named = new Map<string, Extract<Item, { kind: K }>>();
  for (const item of items)
    if (item.kind === kind) named.set((item as Named).name, item as Extract<Item, { kind: K }>);
  return named;
}

export function resolveCount(count: Count, named: Map<string, ConstantItem>): number {
  if (typeof count === "number") return count;
  const constant = named.get(count);
  if (!constant) throw new Error(`unknown constant ${count} used as a count`);
  return constant.value;
}

const alignUp = (n: number, align: number) => Math.ceil(n / align) * align;

function product(values: number[]): number {
  return values.reduce((a, b) => a * b, 1);
}

/** Lays out every record, in order; an embedded record must come before its user. */
export function layOut(definition: Definition): Map<string, LaidOut> {
  const named = byName(definition.items, "constant");
  const done = new Map<string, LaidOut>();
  for (const item of definition.items)
    if (item.kind === "record") done.set(item.name, layOutRecord(item, named, done));
  return done;
}

function elementOf(type: string, done: Map<string, LaidOut>): { bytes: number; align: number } {
  if (isScalar(type)) return { bytes: SCALAR_BYTES[type], align: SCALAR_BYTES[type] };
  const inner = done.get(type);
  if (!inner) throw new Error(`unknown type ${type} (records must be defined before use)`);
  return { bytes: inner.record.bytes, align: inner.align };
}

function layOutRecord(
  record: RecordItem,
  named: Map<string, ConstantItem>,
  done: Map<string, LaidOut>,
): LaidOut {
  const fields: Placed[] = [];
  let offset = 0;
  let align = 1;
  for (const field of record.fields) {
    const element = elementOf(field.type, done);
    const dims = field.count.map((c) => resolveCount(c, named));
    const at = alignUp(offset, element.align);
    if (at !== offset)
      throw new Error(
        `${record.name}.${field.names[0]}: ${at - offset} bytes of padding before it`,
      );
    for (const name of field.names) {
      fields.push({
        field,
        name,
        offset,
        elementBytes: element.bytes,
        elements: product(dims),
        dims,
      });
      offset += element.bytes * product(dims);
    }
    align = Math.max(align, element.align);
  }
  if (offset !== record.bytes)
    throw new Error(`${record.name}: fields fill ${offset} bytes, declared ${record.bytes}`);
  if (record.bytes % align !== 0)
    throw new Error(`${record.name}: ${record.bytes} bytes is not a multiple of its alignment`);
  return { record, fields, align };
}

/** Bytes a placed field takes. */
export function fieldBytes(p: Placed): number {
  return p.elementBytes * p.elements;
}
