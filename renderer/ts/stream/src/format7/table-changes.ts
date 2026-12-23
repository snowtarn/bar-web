// Changes of the tables of types and teams after the first frame (a unit type's model that became
// known, a team with another name): a chunk holds every one up to its end.
import type { TableChange } from "../block/block-writer.ts";
import type { ColumnReader } from "./columns.ts";
import { typeRecords } from "./start.ts";
import { changesOf, TYPE_TABLES, type TypeTable } from "./start-tables.ts";

function changesIn(c: ColumnReader, t: TypeTable, table: number): TableChange[] {
  const changed = changesOf(t);
  const ids = c.values(`${changed.name}.id`);
  const records = typeRecords(c, t, changed, ids);
  return Array.from(c.values(`${changed.name}.frame`), (frame, k) => ({
    frame,
    table,
    record: ids[k] as number,
    bytes: new Uint8Array(records.slice(k * t.words, (k + 1) * t.words).buffer),
  }));
}

export function readTableChanges(c: ColumnReader): TableChange[] {
  return TYPE_TABLES.flatMap((t, table) => changesIn(c, t, table)).sort(
    (a, b) => a.frame - b.frame,
  );
}
