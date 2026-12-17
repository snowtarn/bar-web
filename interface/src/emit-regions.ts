// The C++ header of the block's dimensions and regions: the Dimensions struct,
// where each region lies for given dimensions (PlaceRegions), and the header's
// offsets set from that (SetRegionOffsets).
import { commentLines, cppType } from "./emit-cpp.ts";
import { isScalar } from "./layout.ts";
import type { Count, Definition, Dimension, Region } from "./schema.ts";
import { banner } from "./text.ts";

function dimensionLines(d: Dimension): string[] {
  const value = d.type === "f32" ? "0.0f" : "0";
  return [`\t${cppType(d.type)} ${d.name} = ${value}; // ${d.doc}`];
}

/** A count factor as C++: a number, a constant, or the dimension of `d`. */
export function factor(count: Count, dimensions: Set<string>): string {
  if (typeof count === "number") return String(count);
  return dimensions.has(count) ? `d.${count}` : count;
}

function elementBytes(element: string): string {
  return `sizeof(${isScalar(element) ? cppType(element) : element})`;
}

/** The C++ expression of one copy's bytes: its head, then its elements. */
export function regionBytes(region: Region, dimensions: Set<string>): string {
  const parts = region.head ? [`sizeof(${region.head})`] : [];
  if (region.element) {
    const [first, ...rest] = region.count.map((c) => factor(c, dimensions));
    const product = [`std::size_t(${first})`, ...rest, elementBytes(region.element)];
    parts.push(product.join(" * "));
  }
  return parts.join(" + ");
}

function placeLines(region: Region, dimensions: Set<string>): string[] {
  const start = region.packed ? "static_cast<std::uint32_t>(end)" : "AlignRegion(end)";
  const name = region.name;
  if (region.copies === undefined)
    return [`\tr.${name} = ${start};`, `\tend = r.${name} + ${regionBytes(region, dimensions)};`];
  return [
    `\tr.${name}Bytes = AlignRegion(${regionBytes(region, dimensions)});`,
    `\tr.${name} = ${start};`,
    `\tend = r.${name} + std::size_t(${factor(region.copies, dimensions)}) * r.${name}Bytes;`,
  ];
}

function memberLines(region: Region): string[] {
  const at = `\tstd::uint32_t ${region.name} = 0; // ${region.doc}`;
  if (region.copies === undefined) return [at];
  return [at, `\tstd::uint32_t ${region.name}Bytes = 0; // the bytes of one copy`];
}

function headerFields(definition: Definition): Set<string> {
  const header = definition.items.find((i) => i.kind === "record" && i.name === "Header");
  return new Set(header?.kind === "record" ? header.fields.flatMap((f) => f.names) : []);
}

function offsetLines(definition: Definition): string[] {
  const fields = headerFields(definition);
  const lines = definition.regions.flatMap((region) => {
    const named = [`${region.name}Offset`, `${region.name}Bytes`].filter((f) => fields.has(f));
    return named.map((field) => `\th.${field} = r.${field.replace(/Offset$/, "")};`);
  });
  return [...lines, "\th.blockBytes = r.blockBytes;"];
}

export function emitRegions(definition: Definition): string {
  const dimensions = new Set(definition.dimensions.map((d) => d.name));
  return [
    ...banner("//"),
    "//",
    ...commentLines(
      `The dimensions of a block of render interface layout version ${definition.layoutVersion} and where its regions lie (docs/snapshot.md, "Regions"): each where the one before it ends, at the next multiple of REGION_ALIGNMENT unless it is packed.`,
    ),
    "#pragma once",
    "",
    '#include "RenderInterfaceLayout.h"',
    "",
    "#include <cstddef>",
    "#include <cstdint>",
    "",
    "namespace RenderInterface {",
    "",
    "// The block's sizes, chosen when it is made.",
    "struct Dimensions {",
    ...definition.dimensions.flatMap(dimensionLines),
    "};",
    "",
    "// Where each region begins: bytes from the block's start.",
    "struct Regions {",
    ...definition.regions.flatMap(memberLines),
    "\tstd::uint32_t blockBytes = 0; // the whole block",
    "};",
    "",
    "constexpr std::uint32_t AlignRegion(std::size_t bytes)",
    "{",
    "\treturn static_cast<std::uint32_t>((bytes + REGION_ALIGNMENT - 1) / REGION_ALIGNMENT * REGION_ALIGNMENT);",
    "}",
    "",
    "constexpr Regions PlaceRegions(const Dimensions& d)",
    "{",
    "\tRegions r{};",
    "\tstd::size_t end = sizeof(Header);",
    ...definition.regions.flatMap((region) => placeLines(region, dimensions)),
    "\tr.blockBytes = AlignRegion(end);",
    "\treturn r;",
    "}",
    "",
    "// The header's offsets of the regions, its frame slot size and the block's size.",
    "constexpr void SetRegionOffsets(Header& h, const Regions& r)",
    "{",
    ...offsetLines(definition),
    "}",
    "",
    "} // namespace RenderInterface",
    "",
  ].join("\n");
}
