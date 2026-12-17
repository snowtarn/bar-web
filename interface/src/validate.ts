// Checks of the definition beyond what laying it out checks: names are unique
// in each language, every flag set a field names exists and holds bits, and
// the regions are made of records, constants and dimensions that exist.
import { byName, isScalar } from "./layout.ts";
import type { Count, Definition, FlagsItem, Item, RecordItem, Region } from "./schema.ts";
import { upperSnake } from "./text.ts";

function tsName(item: Item): string | null {
  if (item.kind === "section") return null;
  return item.kind === "enum" ? item.ts : item.name;
}

function cppNames(item: Item): string[] {
  if (item.kind === "flags") return item.members.map((m) => `${item.prefix}${upperSnake(m.name)}`);
  return item.kind === "section" ? [] : [item.name];
}

function duplicates(names: string[]): string[] {
  return names.filter((name, i) => names.indexOf(name) !== i);
}

function isBits(flags: FlagsItem): boolean {
  return flags.members.every((m) => m.value > 0 && Number.isInteger(Math.log2(m.value)));
}

function recordProblems(definition: Definition, flags: Map<string, FlagsItem>): string[] {
  const problems: string[] = [];
  for (const item of definition.items) {
    if (item.kind !== "record") continue;
    for (const field of item.fields) {
      const where = `${item.name}.${field.names.join(",")}`;
      if (field.names.includes("bytes")) problems.push(`${where}: "bytes" is the record's size`);
      if (!field.flags) continue;
      const set = flags.get(field.flags);
      if (!set) problems.push(`${where}: no flag set ${field.flags}`);
      else if (!isBits(set)) problems.push(`${where}: ${field.flags} is not a set of bits`);
    }
  }
  return problems;
}

const fieldNames = (record: RecordItem | undefined) => record?.fields.flatMap((f) => f.names) ?? [];

function shapeProblems(region: Region, records: Map<string, RecordItem>): string[] {
  const problems: string[] = [];
  if (!region.head && !region.element) problems.push("it has neither a head nor elements");
  if (region.head && !records.has(region.head)) problems.push(`no record ${region.head}`);
  if (region.element && !isScalar(region.element) && !records.has(region.element))
    problems.push(`no record ${region.element}`);
  if (region.element && region.count.length === 0) problems.push("elements without a count");
  return problems;
}

const SEQUENCE_FIELDS = ["sequence", "count", "recordBytes", "recordsOffset"];

function recordingProblems(region: Region, records: Map<string, RecordItem>): string[] {
  if (region.recording === "table" && region.head !== "TableHeader")
    return ["a table begins with a TableHeader"];
  if (region.recording === "once" && region.element) return ["copied once: a head only"];
  const head = fieldNames(region.head ? records.get(region.head) : undefined);
  if (region.recording === "sequence" && !SEQUENCE_FIELDS.every((f) => head.includes(f)))
    return [`copied by its sequence: its head needs ${SEQUENCE_FIELDS.join(", ")}`];
  return [];
}

function regionProblems(definition: Definition): string[] {
  const records = byName(definition.items, "record");
  const constantNames = byName(definition.items, "constant");
  const dimensionNames = new Set(definition.dimensions.map((d) => d.name));
  const known = (c: Count) =>
    typeof c === "number" || constantNames.has(c) || dimensionNames.has(c);
  const names = definition.regions.map((r) => r.name);
  const offsets = fieldNames(records.get("Header")).filter((n) => n.endsWith("Offset"));
  return [
    ...duplicates(names).map((n) => `region ${n} is defined twice`),
    ...definition.regions.flatMap((region) =>
      [
        ...shapeProblems(region, records),
        ...recordingProblems(region, records),
        ...[...region.count, ...(region.copies === undefined ? [] : [region.copies])]
          .filter((c) => !known(c))
          .map((c) => `no constant or dimension ${c}`),
      ].map((p) => `region ${region.name}: ${p}`),
    ),
    ...offsets
      .filter((field) => !names.includes(field.replace(/Offset$/, "")))
      .map((field) => `Header.${field} names no region`),
  ];
}

/** Everything wrong with the definition (nothing: it is fine). */
export function problems(definition: Definition): string[] {
  const flags = byName(definition.items, "flags");
  const ts = definition.items.map(tsName).filter((n): n is string => n !== null);
  const cpp = definition.items.flatMap(cppNames);
  return [
    ...duplicates(ts).map((n) => `TypeScript name ${n} is used twice`),
    ...duplicates(cpp).map((n) => `C++ name ${n} is used twice`),
    ...recordProblems(definition, flags),
    ...regionProblems(definition),
  ];
}
