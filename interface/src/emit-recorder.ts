// The recorder's header of the regions it copies by the definition's
// `recording`: the tables, and the regions copied once or by their sequence,
// each in the order they lie in the block (the order of a recording's patches).
import { commentLines } from "./emit-cpp.ts";
import type { Definition, Region } from "./schema.ts";
import { banner } from "./text.ts";

const NS = "RenderInterface::";
const headerField = (region: Region) => `offsetof(${NS}Header, ${region.name}Offset)`;

function tableLines(definition: Definition): string[] {
  const tables = definition.regions.filter((r) => r.recording === "table");
  return [
    "// Tables (a TableHeader, then records): whole in the first frame and whenever",
    "// their sequence changed. The header fields that hold their offsets.",
    "constexpr std::uint32_t TABLES[] = {",
    ...tables.map((r) => `\t${headerField(r)},`),
    "};",
  ];
}

function regionLine(region: Region): string {
  const head = `${NS}${region.head}`;
  if (region.recording === "once")
    return `\t{${headerField(region)}, Copy::Once, sizeof(${head}), 0, 0, 0},`;
  const at = (field: string) => `offsetof(${head}, ${field})`;
  const words = [at("count"), at("recordBytes"), at("recordsOffset")].join(", ");
  return `\t{${headerField(region)}, Copy::OnSequence, 0, ${words}},`;
}

function regionLines(definition: Definition): string[] {
  const once = definition.regions.filter((r) => r.recording === "once");
  const sequence = definition.regions.filter((r) => r.recording === "sequence");
  return [
    "// Other regions copied whole: once, in the first frame (`bytes` of them), or",
    "// in every frame in which their first word (their sequence) changed, as long",
    "// as their header says (recordsOffset + count * recordBytes, at these offsets",
    "// in it).",
    "enum class Copy { Once, OnSequence };",
    "",
    "struct Region {",
    "\tstd::uint32_t headerField;",
    "\tCopy copy;",
    "\tstd::uint32_t bytes;",
    "\tstd::uint32_t countAt;",
    "\tstd::uint32_t recordBytesAt;",
    "\tstd::uint32_t recordsOffsetAt;",
    "};",
    "",
    "constexpr Region REGIONS[] = {",
    ...[...once, ...sequence].map(regionLine),
    "};",
  ];
}

export function emitRecorder(definition: Definition): string {
  return [
    ...banner("//"),
    "//",
    ...commentLines(
      "The regions the recorder copies as the definition's `recording` says; the rest it copies by rules of its own (RecorderBlockDiff.cpp).",
    ),
    "#pragma once",
    "",
    '#include "generated/RenderInterfaceLayout.h"',
    "",
    "#include <cstddef>",
    "#include <cstdint>",
    "",
    "namespace Recorder {",
    "",
    ...tableLines(definition),
    "",
    ...regionLines(definition),
    "",
    "} // namespace Recorder",
    "",
  ].join("\n");
}
