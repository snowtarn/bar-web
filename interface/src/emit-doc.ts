// The tables of docs/snapshot.md: one per record and one of the regions,
// between markers that name them. Text outside the markers is the document's
// own and is kept as it is.
import { byName, fieldBytes, type LaidOut, layOut, type Placed } from "./layout.ts";
import type { Definition, Field, FlagsItem, Region } from "./schema.ts";
import { upperSnake } from "./text.ts";

const BEGIN = /^<!-- generated: (\w+) \(interface\/src\/definition; do not edit\) -->$/;
const END = "<!-- end generated -->";

export function beginMarker(record: string): string {
  return `<!-- generated: ${record} (interface/src/definition; do not edit) -->`;
}

/** The field's type as the tables write it: `u32`, `f32 ×3`, `char[48] ×2`, `CommandRecord ×112`. */
export function typeText(field: Field, dims: number[]): string {
  if (field.reserved) return "";
  if (field.type === "char") {
    const outer = dims.slice(0, -1);
    const base = `char[${dims[dims.length - 1]}]`;
    return outer.length ? `${base} ×${outer.join(" × ")}` : base;
  }
  const many = field.names.length > 1 ? [field.names.length] : dims;
  return many.length ? `${field.type} ×${many.join(" × ")}` : field.type;
}

function offsetText(first: Placed, bytes: number): string {
  if (!first.field.reserved || bytes <= 4) return String(first.offset);
  return `${first.offset}–${first.offset + bytes - 1}`;
}

/** The bits of a flag set as a sentence: bit 0 `PRESENT`; bit 4 `COMMANDER`: … */
export function bitsText(flags: FlagsItem): string {
  return flags.members
    .map((m) => {
      const name = `bit ${Math.log2(m.value)} \`${upperSnake(m.name)}\``;
      return `${name}${m.doc ? `: ${m.doc}` : ""}`;
    })
    .join("; ");
}

function meaning(field: Field, flags: Map<string, FlagsItem>): string {
  const set = field.flags ? flags.get(field.flags) : undefined;
  const parts = [field.doc, set ? bitsText(set) : ""].filter(Boolean).join("; ");
  return parts.replaceAll("|", "\\|");
}

/** The rows of one record's table, a field group (`x, y, z`) in one row. */
function rows(laid: LaidOut, flags: Map<string, FlagsItem>): string[] {
  return laid.record.fields.map((field) => {
    const placed = laid.fields.filter((p) => p.field === field);
    const first = placed[0] as Placed;
    const bytes = placed.reduce((sum, p) => sum + fieldBytes(p), 0);
    const cells = [
      offsetText(first, bytes),
      typeText(field, first.dims),
      field.names.join(", "),
      meaning(field, flags),
    ];
    return `| ${cells.join(" | ")} |`.replaceAll("  ", " ");
  });
}

export function recordTable(laid: LaidOut, flags: Map<string, FlagsItem>): string[] {
  return [
    "| Offset | Type | Field | Meaning |",
    "| ---: | --- | --- | --- |",
    ...rows(laid, flags),
  ];
}

/** The marker name of the regions' table. */
export const REGIONS = "regions";

const RECORDING: Record<string, string> = {
  table: "a table: whole in the first frame and when its sequence changes",
  once: "in the first frame",
  sequence: "whole when its sequence changes",
};

/** A region's bytes as the table writes them: `TableHeader + teamCount × TeamRecord`. */
export function sizeText(region: Region): string {
  const elements = region.element ? [[...region.count, region.element].join(" × ")] : [];
  const one = [...(region.head ? [region.head] : []), ...elements].join(" + ");
  if (region.copies === undefined) return one;
  return `${region.copies} × (${one}), each aligned`;
}

export function regionTable(definition: Definition, laid: Map<string, LaidOut>): string[] {
  const header = new Set(laid.get("Header")?.fields.map((p) => p.name) ?? []);
  const rows = definition.regions.map((r) => {
    const field = header.has(`${r.name}Offset`) ? `\`${r.name}Offset\`` : "";
    const cells = [
      r.name,
      field,
      sizeText(r),
      r.packed ? "no" : "yes",
      RECORDING[r.recording ?? ""] ?? "",
    ];
    return `| ${cells.join(" | ")} |`.replaceAll("  ", " ");
  });
  return [
    "| Region | Header field | Bytes | Aligned | In a recording |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
  ];
}

/**
 * The document with every marked table made again from the definition. Every
 * record must be marked exactly once, so that a new record cannot go undocumented.
 */
export function emitDoc(definition: Definition, document: string): string {
  const laid = layOut(definition);
  const flags = byName(definition.items, "flags");
  const seen = new Set<string>();
  const out: string[] = [];
  const lines = document.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    out.push(line);
    const name = BEGIN.exec(line)?.[1];
    if (!name) continue;
    const record = laid.get(name);
    if (!record && name !== REGIONS)
      throw new Error(`docs/snapshot.md marks ${name}, which is not a record`);
    if (seen.has(name)) throw new Error(`docs/snapshot.md marks ${name} twice`);
    seen.add(name);
    while (i + 1 < lines.length && lines[i + 1] !== END) i++;
    if (i + 1 >= lines.length) throw new Error(`docs/snapshot.md: ${name}'s table has no end`);
    out.push(...(record ? recordTable(record, flags) : regionTable(definition, laid)));
  }
  const expected = [...laid.keys(), ...(definition.regions.length ? [REGIONS] : [])];
  const missing = expected.filter((name) => !seen.has(name));
  if (missing.length) throw new Error(`docs/snapshot.md has no table for ${missing.join(", ")}`);
  return out.join("\n");
}
