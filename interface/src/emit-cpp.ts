// The C++ header: constants, flags, enumerations and structs, each struct with
// its size and every field's offset asserted, so that the compiler checks the
// offsets every other output was given.
import { byName, type LaidOut, layOut } from "./layout.ts";
import type {
  ConstantItem,
  ConstantType,
  Definition,
  EnumItem,
  Field,
  FlagsItem,
  RecordItem,
  SectionItem,
} from "./schema.ts";
import { banner, upperSnake, wrap } from "./text.ts";

const CPP_TYPES: Record<ConstantType | "char", string> = {
  u8: "std::uint8_t",
  u16: "std::uint16_t",
  u32: "std::uint32_t",
  u64: "std::uint64_t",
  i8: "std::int8_t",
  i16: "std::int16_t",
  i32: "std::int32_t",
  i64: "std::int64_t",
  f32: "float",
  char: "char",
  size: "std::size_t",
  int: "int",
};

const COMMENT_WIDTH = 100;
const TRAILING_WIDTH = 110; // a declaration and its comment on one line, at most

export function cppType(type: string): string {
  return CPP_TYPES[type as ConstantType] ?? type;
}

/** A constant's value as C++ writes it for its type. */
export function cppValue(value: number, type: ConstantType): string {
  if (type === "f32") return Number.isInteger(value) ? `${value}.0f` : `${value}f`;
  if (value < 0 || type === "size" || type === "int") return String(value);
  const unsigned = type === "u32" || type === "u64" ? "u" : "";
  const bits = Math.log2(value);
  if (value >= 0x10000 && Number.isInteger(bits)) return `1u << ${bits}`;
  if (value >= 0xff && Number.isInteger(Math.log2(value + 1)))
    return `0x${value.toString(16)}${unsigned}`;
  if (value > 0xffff) return `0x${value.toString(16).toUpperCase()}`;
  return String(value);
}

export function commentLines(text: string, indent = ""): string[] {
  return wrap(text, COMMENT_WIDTH - indent.length - 3).map((l) => `${indent}// ${l}`);
}

/** A declaration with its comment after it, or above it when the line would be too long. */
function commented(declaration: string, comment: string, indent = ""): string[] {
  if (!comment) return [`${indent}${declaration}`];
  const line = `${indent}${declaration} // ${comment}`;
  if (line.length + 3 * indent.length <= TRAILING_WIDTH) return [line];
  return [...commentLines(comment, indent), `${indent}${declaration}`];
}

function constantLines(c: ConstantItem): string[] {
  const declaration = `constexpr ${cppType(c.type)} ${c.name} = ${cppValue(c.value, c.type)};`;
  return commented(declaration, c.doc);
}

function flagsLines(f: FlagsItem): string[] {
  const lines = commentLines(f.doc);
  for (const m of f.members) {
    const name = `${f.prefix}${upperSnake(m.name)}`;
    const declaration = `constexpr ${cppType(f.type)} ${name} = ${cppValue(m.value, f.type)};`;
    lines.push(...commented(declaration, m.doc.trim()));
  }
  return lines;
}

function enumLines(e: EnumItem): string[] {
  const members = e.members.flatMap((m) =>
    commented(`${m.name} = ${m.value},`, m.doc.trim(), "\t"),
  );
  return [...commentLines(e.doc), `enum class ${e.name} : ${cppType(e.type)} {`, ...members, "};"];
}

function dimensions(field: Field): string {
  return field.count.map((c) => `[${c}]`).join("");
}

function fieldComment(field: Field, flagPrefix: Map<string, string>): string {
  const bits = field.flags ? `${flagPrefix.get(field.flags)}*` : "";
  return [field.doc, bits].filter(Boolean).join("; ");
}

function fieldLines(field: Field, flagPrefix: Map<string, string>): string[] {
  const names = field.names.map((n) => `${n}${dimensions(field)}`).join(", ");
  const declaration = `${cppType(field.type)} ${names};`;
  return commented(declaration, fieldComment(field, flagPrefix), "\t");
}

function assertLines(laid: LaidOut): string[] {
  const name = laid.record.name;
  return [
    `static_assert(sizeof(${name}) == ${laid.record.bytes});`,
    ...laid.fields.map((p) => `static_assert(offsetof(${name}, ${p.name}) == ${p.offset});`),
  ];
}

function recordLines(r: RecordItem, laid: LaidOut, flagPrefix: Map<string, string>): string[] {
  return [
    ...commentLines(r.doc),
    `struct ${r.name} {`,
    ...r.fields.flatMap((f) => fieldLines(f, flagPrefix)),
    "};",
    ...assertLines(laid),
  ];
}

function sectionLines(s: SectionItem): string[] {
  const doc = s.doc ? ["", ...commentLines(s.doc)] : [];
  return [`// ---- ${s.title} ----`, ...doc];
}

const INTRO = [
  "The fixed binary layout of the block the engine side publishes for renderers",
  "(docs/snapshot.md). Everything is little-endian. All offsets are in bytes from the start of",
  "the block, so a copy of the block (another wasm module's memory, a file) reads the same way.",
  "Nothing here depends on the engine.",
].join(" ");

export function emitCpp(definition: Definition): string {
  const laid = layOut(definition);
  const flags = byName(definition.items, "flags");
  const flagPrefix = new Map([...flags].map(([name, f]) => [name, f.prefix]));
  const blocks = definition.items.map((item) => {
    if (item.kind === "constant") return constantLines(item);
    if (item.kind === "flags") return flagsLines(item);
    if (item.kind === "enum") return enumLines(item);
    if (item.kind === "section") return sectionLines(item);
    return recordLines(item, laid.get(item.name) as LaidOut, flagPrefix);
  });
  return [
    ...banner("//"),
    "//",
    ...commentLines(
      `Render interface, layout version ${definition.layoutVersion}, live version ${definition.liveVersion}. ${INTRO}`,
    ),
    "#pragma once",
    "",
    "#include <cstddef>",
    "#include <cstdint>",
    "",
    "namespace RenderInterface {",
    "",
    ...blocks.flatMap((b) => [...b, ""]),
    "} // namespace RenderInterface",
    "",
  ].join("\n");
}
