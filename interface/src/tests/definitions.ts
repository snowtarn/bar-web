// Small definitions for the generator's tests.
import {
  char,
  constant,
  type Definition,
  dimension,
  f32,
  flags,
  type Item,
  record,
  region,
  reserved,
  u8,
  u16,
  u32,
} from "../schema.ts";

export function definitionOf(...items: Item[]): Definition {
  return { layoutVersion: 3, liveVersion: 4, items, dimensions: [], regions: [] };
}

/** A record with a field of each kind: scalars, a group, a counted array, a string, reserved space. */
export function sample(): Definition {
  return definitionOf(
    constant("SLOTS", "size", 2, "slots"),
    flags("SampleFlags", "SAMPLE_", "u8", "A sample's flags.", [
      ["Live", 1, "it lives"],
      ["Gone", 2, "it is gone"],
    ]),
    record("Sample", 32, "A sample.", [
      u32("id", "its id"),
      u16("kind", "its kind"),
      u8("team", ""),
      u8("flags", "", { flags: "SampleFlags" }),
      f32("x, y", "where"),
      u16("slots", "two slots", { count: "SLOTS" }),
      char("name", 8, "its name"),
      reserved(1),
    ]),
  );
}

/** A block of a header, a table copied as a table and a ring of two packed copies. */
export function blockSample(): Definition {
  return {
    layoutVersion: 3,
    liveVersion: 4,
    items: [
      constant("REGION_ALIGNMENT", "size", 64),
      constant("COPIES", "u32", 2),
      record("Header", 16, "", [u32("magic, tableOffset, ringOffset, blockBytes")]),
      record("TableHeader", 16, "", [u32("sequence, count, recordBytes, recordsOffset")]),
      record("Item", 8, "", [u32("a, b")]),
    ],
    dimensions: [dimension("items", "u32", "items in the table")],
    regions: [
      region("table", "the table", {
        head: "TableHeader",
        element: "Item",
        count: ["items"],
        recording: "table",
      }),
      region("ring", "the ring", { element: "u8", count: [3], copies: "COPIES", packed: true }),
    ],
  };
}
