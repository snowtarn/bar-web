// The TypeScript module: constants, flags and enumerations as objects, and per
// record its fields' byte offsets (and `bytes`, its size). A string field also
// has `<name>Bytes`, the length of one string. Reserved space is left out.
import { emitTsRegions } from "./emit-ts-regions.ts";
import { type LaidOut, layOut, type Placed } from "./layout.ts";
import type {
  ConstantItem,
  Definition,
  EnumItem,
  FlagsItem,
  Member,
  RecordItem,
  SectionItem,
} from "./schema.ts";
import { banner, wrap } from "./text.ts";

const COMMENT_WIDTH = 100;

function docLines(text: string, indent = ""): string[] {
  const words = wrap(text, COMMENT_WIDTH - indent.length - 4);
  if (words.length === 0) return [];
  if (words.length === 1) return [`${indent}/** ${words[0]} */`];
  return [`${indent}/**`, ...words.map((l) => `${indent} * ${l}`), `${indent} */`];
}

/** A number as TypeScript writes it: large bit patterns in hexadecimal. */
export function tsValue(value: number): string {
  if (value > 0xffff && Number.isInteger(value)) return `0x${value.toString(16)}`;
  return String(value);
}

function constantLines(c: ConstantItem): string[] {
  return [...docLines(c.doc), `export const ${c.name} = ${tsValue(c.value)};`];
}

function memberLines(m: Member): string[] {
  return [...docLines(m.doc, "  "), `  ${m.name}: ${tsValue(m.value)},`];
}

function objectLines(name: string, doc: string, body: string[]): string[] {
  return [...docLines(doc), `export const ${name} = {`, ...body, "} as const;"];
}

function namedValues(item: FlagsItem | EnumItem, name: string): string[] {
  return objectLines(name, item.doc, item.members.flatMap(memberLines));
}

function placedLines(p: Placed): string[] {
  const doc = docLines(p.field.doc, "  ");
  const offset = [...doc, `  ${p.name}: ${p.offset},`];
  if (p.field.type !== "char") return offset;
  return [...offset, `  ${p.name}Bytes: ${p.dims[p.dims.length - 1]},`];
}

function recordLines(r: RecordItem, laid: LaidOut): string[] {
  const fields = laid.fields.filter((p) => !p.field.reserved).flatMap(placedLines);
  const doc = `${r.doc} Byte offsets; \`bytes\`: its size.`;
  return objectLines(r.name, doc, [...fields, `  bytes: ${r.bytes},`]);
}

function sectionLines(s: SectionItem): string[] {
  return [`// ---- ${s.title} ----`];
}

// Every record by name, and each one's field types (a scalar, `char` for a
// string, or an embedded record's name), for code that reads or writes
// records by field name.
function catalogueLines(laid: Map<string, LaidOut>): string[] {
  const records = [...laid.values()].map((l) => l.record);
  const types = (r: RecordItem) =>
    r.fields
      .filter((f) => !f.reserved)
      .flatMap((f) => f.names.map((n) => `    ${n}: "${f.type}",`));
  return [
    "/** Every record, by name. */",
    "export const Records = {",
    ...records.map((r) => `  ${r.name},`),
    "} as const;",
    "",
    "/** Each record's field types: a scalar, `char` (a string) or a record's name. */",
    "export const FieldTypes = {",
    ...records.flatMap((r) => [`  ${r.name}: {`, ...types(r), "  },"]),
    "} as const;",
  ];
}

export function emitTs(definition: Definition): string {
  const laid = layOut(definition);
  const blocks = definition.items.map((item) => {
    if (item.kind === "constant") return constantLines(item);
    if (item.kind === "flags") return namedValues(item, item.name);
    if (item.kind === "enum") return namedValues(item, item.ts);
    if (item.kind === "section") return sectionLines(item);
    return recordLines(item, laid.get(item.name) as LaidOut);
  });
  return [
    ...banner("//"),
    `// Render interface, layout version ${definition.layoutVersion}, live version ${definition.liveVersion} (docs/snapshot.md).`,
    "",
    ...blocks.flatMap((b) => [...b, ""]),
    ...emitTsRegions(definition, laid),
    "",
    ...catalogueLines(laid),
  ]
    .join("\n")
    .replace(/\n*$/, "\n");
}
