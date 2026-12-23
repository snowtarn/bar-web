// The block's regions as TypeScript data, for code that lays a block out without an engine: each
// region's head and element in bytes and its count, in the order they lie in the block.
import { byName, isScalar, type LaidOut, resolveCount, SCALAR_BYTES } from "./layout.ts";
import type { Count, Definition, Region } from "./schema.ts";

type Constants = Parameters<typeof resolveCount>[1];

/** Numbers rather than names: a bundler can then leave the list out where it is not used. */
function countOf(count: Count, constants: Constants): string {
  const known = typeof count === "number" || constants.has(count);
  return known ? String(resolveCount(count, constants)) : `"${count}"`;
}

function bytesOf(type: string | undefined, laid: Map<string, LaidOut>): string {
  if (type === undefined) return "0";
  if (isScalar(type)) return String(SCALAR_BYTES[type]);
  const record = laid.get(type)?.record;
  if (!record) throw new Error(`unknown record ${type} in a region`);
  return String(record.bytes);
}

function regionLines(region: Region, laid: Map<string, LaidOut>, constants: Constants) {
  const members = [
    `name: "${region.name}"`,
    `head: ${bytesOf(region.head, laid)}`,
    `element: ${bytesOf(region.element, laid)}`,
    `count: [${region.count.map((c) => countOf(c, constants)).join(", ")}]`,
    ...(region.copies === undefined ? [] : [`copies: ${countOf(region.copies, constants)}`]),
    `packed: ${region.packed}`,
  ];
  return [`  // ${region.doc}`, "  {", ...members.map((m) => `    ${m},`), "  },"];
}

export function emitTsRegions(definition: Definition, laid: Map<string, LaidOut>): string[] {
  const constants = byName(definition.items, "constant");
  return [
    "/**",
    " * The block's regions after its header, in their order: `head` bytes, then the product of `count`",
    " * elements of `element` bytes; `copies` of that, each aligned. A region begins where the one before",
    " * it ends, at the next multiple of REGION_ALIGNMENT unless it is `packed`.",
    " */",
    "export const BlockRegions = [",
    ...definition.regions.flatMap((r) => regionLines(r, laid, constants)),
    "] as const;",
  ];
}
